import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { GET } from '../app/api/proxy/route.ts';

test('uses Instagram referer for fbcdn video downloads', async (t) => {
  let headers;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    headers = options.headers;
    return new Response('video bytes', { headers: { 'content-type': 'video/mp4' } });
  });
  const request = new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent('https://scontent.fbcdn.net/video.mp4')}&kind=video`);
  const response = await GET(request);
  assert.equal(response.status, 200);
  assert.equal(headers.Referer, 'https://www.instagram.com/');
  assert.equal(await response.text(), 'video bytes');
});

test('uses TikTok referer for TikTok images', async (t) => {
  let headers;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    headers = options.headers;
    return new Response('image bytes', { headers: { 'content-type': 'image/jpeg' } });
  });
  const request = new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent('https://example.tiktokcdn.com/image.jpg')}&kind=image`);
  const response = await GET(request);
  assert.equal(response.status, 200);
  assert.equal(headers.Referer, 'https://www.tiktok.com/');
});

test('relays media hosts only, never site pages', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('bytes', { headers: { 'content-type': 'video/mp4' } }));

  for (const blocked of [
    'https://www.instagram.com/reel/Cx1y2z/',
    'https://www.tiktok.com/@creator/video/123',
    'https://m.tiktok.com/share/video/123',
    'https://www.tiktok.com/aweme/v1/feed/?count=10',
    'https://example.com/video.mp4',
  ]) {
    const response = await GET(new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent(blocked)}`));
    assert.equal(response.status, 400, `${blocked} must not be relayed`);
  }

  for (const allowed of [
    'https://scontent.cdninstagram.com/v/t50/video.mp4',
    'https://scontent-lax3-1.fbcdn.net/video.mp4',
    'https://v16-webapp-prime.us.tiktok.com/video/tos/example.mp4',
    'https://v19-webapp-prime.tiktok.com/video/tos/example.mp4',
    'https://p16-sign-va.tiktokcdn-us.com/obj/cover.jpg',
    // TikTok's own media endpoint: it redirects to a working edge when the raw
    // edge URL is refused for this server's IP.
    'https://www.tiktok.com/aweme/v1/play/?file_id=765fefb649d140c4a80621701774d70d&item_id=7526571418700614930',
    'https://www.tikwm.com/video/example.mp4',
  ]) {
    const response = await GET(new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent(allowed)}`));
    assert.equal(response.status, 200, `${allowed} should still download`);
  }
});

test('saves an audio download as audio even when the CDN labels it video', async (t) => {
  // TikTok serves some real MP3s with `Content-Type: video/mp4`; phones then keep
  // the file as a broken video. An audio download must always come back as audio.
  t.mock.method(globalThis, 'fetch', async () => new Response('ID3 bytes', { headers: { 'content-type': 'video/mp4' } }));
  const url = 'https://v16-ies-music.tiktokcdn-us.com/obj/ies-music/song.mp3?mime_type=audio_mpeg';
  const response = await GET(
    new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent(url)}&kind=audio&filename=song.mp3`),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.match(response.headers.get('content-disposition'), /song\.mp3/);
  assert.equal(await response.text(), 'ID3 bytes');
});

test('keeps a truthful audio type from the CDN', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('m4a bytes', { headers: { 'content-type': 'audio/mp4' } }));
  const response = await GET(
    new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent('https://v16.tiktokcdn.com/a.m4a')}&kind=audio&filename=a.m4a`),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mp4');
});
