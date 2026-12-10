import test from 'node:test';
import assert from 'node:assert/strict';
import { apiUrl, mediaUrl, normalizeApiBase } from '../src/api-url.ts';

test('normalizes an API origin and resolves routes against it', () => {
  assert.equal(normalizeApiBase(' https://luna.example.com/ '), 'https://luna.example.com');
  assert.equal(apiUrl('https://luna.example.com', '/api/download'), 'https://luna.example.com/api/download');
  assert.equal(apiUrl('http://192.168.1.5:3000', '/api/proxy?kind=video'), 'http://192.168.1.5:3000/api/proxy?kind=video');
});

test('resolves relative media URLs and preserves absolute CDN URLs', () => {
  assert.equal(mediaUrl('https://luna.example.com', '/api/proxy?kind=video'), 'https://luna.example.com/api/proxy?kind=video');
  assert.equal(mediaUrl('https://luna.example.com', '//cdn.example.com/cover.jpg'), 'https://cdn.example.com/cover.jpg');
  assert.equal(mediaUrl('https://luna.example.com', 'https://cdn.example.com/video.mp4'), 'https://cdn.example.com/video.mp4');
  assert.equal(mediaUrl('https://luna.example.com', null), '');
});

test('rejects malformed origins, non-web protocols, and local loopback hosts', () => {
  for (const input of [
    'not a URL',
    'ftp://luna.example.com',
    'https://user@luna.example.com',
    'https://luna.example.com/api',
    'https://luna.example.com/?token=secret',
    'http://localhost:3000',
    'http://api.localhost:3000',
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
  ]) {
    assert.throws(() => normalizeApiBase(input));
  }
});
