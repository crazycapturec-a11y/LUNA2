import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { fetchDirectTikTok } from '../app/lib/tiktok-direct.ts';
import { GET as proxy } from '../app/api/proxy/route.ts';

const page = 'https://www.tiktok.com/@creator/video/123456789';

test('supports SIGI_STATE data for the requested video', async (t) => {
  const data = { ItemModule: { '123456789': { id: '123456789', desc: 'caption', video: { downloadAddr: 'https://v.tiktokcdn.com/v.mp4' } } } };
  t.mock.method(globalThis, 'fetch', async () => new Response(`<script id="SIGI_STATE">${JSON.stringify(data)}</script>`));
  assert.equal((await fetchDirectTikTok(page)).sd, 'https://v.tiktokcdn.com/v.mp4');
});

test('rejects page data for a different video', async (t) => {
  const data = { __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { id: '111111111', video: { playAddr: 'https://v.tiktokcdn.com/v.mp4' } } } } } };
  t.mock.method(globalThis, 'fetch', async () => new Response(`<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">${JSON.stringify(data)}</script>`));
  assert.equal(await fetchDirectTikTok(page), null);
});

const playEndpoint =
  'https://www.tiktok.com/aweme/v1/play/?file_id=765fefb649d140c4a80621701774d70d&item_id=7526571418700614930';
const refusedEdge = 'https://v16-webapp-prime.us.tiktok.com/video/tos/example.mp4';

test('tries TikTok\u2019s play endpoint before the raw CDN edge', async (t) => {
  const data = {
    __DEFAULT_SCOPE__: {
      'webapp.video-detail': {
        itemInfo: {
          itemStruct: {
            id: '123456789',
            video: {
              bitrateInfo: [
                { Bitrate: 2000000, PlayAddr: { UrlList: [refusedEdge] } },
                { Bitrate: 900000, PlayAddr: { UrlList: [playEndpoint] } },
              ],
            },
          },
        },
      },
    },
  };
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(`<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(data)}</script>`),
  );
  const result = await fetchDirectTikTok(page);
  assert.equal(result.videoCandidates[0], playEndpoint);
  assert.equal(result.hd, playEndpoint);
});

test('follows the play endpoint redirect to the CDN edge', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url) === playEndpoint) return new Response(null, { status: 302, headers: { location: refusedEdge } });
    if (String(url) === refusedEdge) return new Response('video bytes', { headers: { 'content-type': 'video/mp4' } });
    throw new Error(`Unexpected URL ${url}`);
  });
  const response = await proxy(
    new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent(playEndpoint)}&kind=video`),
  );
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'video bytes');
});

const pageWithMusic = (music) =>
  `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({
    __DEFAULT_SCOPE__: {
      'webapp.video-detail': {
        itemInfo: {
          itemStruct: {
            id: '123456789',
            video: { playAddr: 'https://v.tiktokcdn.com/v.mp4' },
            music: { playUrl: music },
          },
        },
      },
    },
  })}</script>`;

test('ignores a \u201cmusic\u201d URL that is really the sound\u2019s MP4 rendition', async (t) => {
  const bad = 'https://v16-ies-music.tiktokcdn-us.com/x/?mime_type=video_mp4';
  t.mock.method(globalThis, 'fetch', async () => new Response(pageWithMusic(bad)));
  const result = await fetchDirectTikTok(page);
  assert.equal(result.music, '');
});

test('keeps a music URL that TikTok marks as audio', async (t) => {
  const good = 'https://v16-ies-music.tiktokcdn-us.com/x/?mime_type=audio_mpeg';
  t.mock.method(globalThis, 'fetch', async () => new Response(pageWithMusic(good)));
  const result = await fetchDirectTikTok(page);
  assert.equal(result.music, good);
});

test('uses the TikWM referer for TikWM-hosted files', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('bytes'));
  const response = await proxy(new NextRequest(`http://test.local/api/proxy?url=${encodeURIComponent('https://www.tikwm.com/video/example.mp4')}`));
  assert.equal(response.status, 200);
  assert.equal(mock.mock.calls[0].arguments[1].headers.Referer, 'https://www.tikwm.com/');
});
