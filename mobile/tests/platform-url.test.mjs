import test from 'node:test';
import assert from 'node:assert/strict';
import { findSupportedLink } from '../src/platform-url.ts';

test('detects TikTok short links inside copied share text', () => {
  assert.deepEqual(
    findSupportedLink('Watch this 🎬 https://vt.tiktok.com/ZSpC8nYxp/'),
    { platform: 'TikTok', url: 'https://vt.tiktok.com/ZSpC8nYxp/' },
  );
});

test('detects Instagram links and removes tracking query/hash data', () => {
  assert.deepEqual(
    findSupportedLink('https://www.instagram.com/reel/ABC123/?igsh=sample#comments'),
    { platform: 'Instagram', url: 'https://www.instagram.com/reel/ABC123/?igsh=sample' },
  );
});

test('rejects deceptive domains, credentials, and explicit ports', () => {
  assert.equal(findSupportedLink('https://instagram.com.evil.example/p/ABC'), null);
  assert.equal(findSupportedLink('https://user@www.tiktok.com/@user/video/123'), null);
  assert.equal(findSupportedLink('https://www.tiktok.com:444/@user/video/123'), null);
});

test('finds a supported link after unrelated URLs in a share message', () => {
  assert.deepEqual(
    findSupportedLink('Read more https://example.com then watch https://www.instagram.com/p/XYZ/'),
    { platform: 'Instagram', url: 'https://www.instagram.com/p/XYZ/' },
  );
});
