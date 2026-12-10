import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://test.local/' });
Object.defineProperty(globalThis, 'window', { value: dom.window, configurable: true });
Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: dom.window.localStorage, configurable: true });
dom.window.scrollTo = () => {};
const React = await import('react');
const { render, screen, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
const { default: Home } = await import('../app/page.tsx');

test('share text auto-selects its platform and the real lookup drives the steps', async (t) => {
  localStorage.clear();
  t.after(cleanup);
  let resolveRequest;
  const fetchMock = t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { resolveRequest = resolve; }));
  render(React.createElement(Home));
  const input = screen.getByRole('textbox', { name: 'Video link or share text' });
  fireEvent.change(input, { target: { value: 'Look at this https://vt.tiktok.com/ZSpC8nYxp/ 🎬' } });
  assert.ok(screen.getByText('TikTok link detected'));
  fireEvent.click(screen.getByRole('button', { name: 'Download', exact: true }));
  await waitFor(() => assert.equal(fetchMock.mock.callCount(), 1));
  assert.equal(fetchMock.mock.calls[0].arguments[0], '/api/tiktok/info?url=https%3A%2F%2Fvt.tiktok.com%2FZSpC8nYxp%2F');
  assert.equal(screen.getByText('Fetch').getAttribute('aria-current'), 'step');
  assert.equal(input.disabled, true);
  resolveRequest(Response.json({ title: 'Test video', author: 'creator', downloadUrls: { hd: '/api/proxy?url=valid', sd: null, mp3: null } }));
  await screen.findByRole('heading', { name: 'Test video' });
  assert.equal(screen.getByText('Download', { selector: 'li' }).getAttribute('aria-current'), 'step');
  assert.ok(screen.getByRole('button', { name: /Download HD/ }));
  assert.equal(screen.queryByRole('button', { name: /Download SD/ }), null);
  const stored = JSON.parse(localStorage.getItem('luna-history'));
  assert.equal(stored[0].url, 'https://vt.tiktok.com/ZSpC8nYxp/');
  assert.equal(stored[0].downloads, undefined);
});

test('switches platform from pasted URL and restores history without reusing expired download links', async (t) => {
  localStorage.setItem('luna-history', JSON.stringify([{ platform: 'Instagram', title: 'Old reel', url: 'https://www.instagram.com/reel/ABC123/', downloads: { hd: '/expired' } }]));
  t.after(cleanup);
  render(React.createElement(Home));
  fireEvent.click(screen.getByRole('button', { name: /Old reel/ }));
  assert.equal(screen.getByRole('button', { name: /Instagram Reels/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(screen.queryByRole('button', { name: /Download Video/ }), null);
  assert.ok(screen.getByText(/fetch it again for fresh download links/i));
  const input = screen.getByRole('textbox', { name: 'Video link or share text' });
  fireEvent.change(input, { target: { value: 'https://www.instagram.com/reel/XYZ789/' } });
  assert.equal(screen.getByRole('button', { name: /Instagram Reels/ }).getAttribute('aria-pressed'), 'true');
  assert.ok(screen.getByText('Instagram link detected'));
  // YouTube is no longer offered anywhere in the UI.
  assert.equal(screen.queryByRole('button', { name: /YouTube/i }), null);
});

test('rejects deceptive links without making a lookup', async (t) => {
  localStorage.clear();
  t.after(cleanup);
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected'); });
  render(React.createElement(Home));
  fireEvent.change(screen.getByRole('textbox', { name: 'Video link or share text' }), { target: { value: 'https://tiktok.com.evil.example/video' } });
  fireEvent.click(screen.getByRole('button', { name: 'Download', exact: true }));
  assert.ok(screen.getByRole('alert').textContent.includes('TikTok or Instagram'));
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('shows an animated success toast when a video finishes downloading', async (t) => {
  localStorage.clear();
  t.after(cleanup);

  const originalSetTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    const timer = originalSetTimeout(callback, delay, ...args);
    if (delay >= 60_000) timer.unref?.();
    return timer;
  });
  t.mock.method(URL, 'createObjectURL', () => 'blob:mock-download');
  t.mock.method(URL, 'revokeObjectURL', () => {});
  const clickMock = t.mock.method(dom.window.HTMLAnchorElement.prototype, 'click', () => {});
  let fetchCount = 0;
  const fetchMock = t.mock.method(globalThis, 'fetch', async (input) => {
    fetchCount += 1;
    if (fetchCount === 1) {
      return Response.json({ title: 'Toast video', author: 'creator', downloadUrls: { hd: '/api/proxy?url=video', sd: null, mp3: null } });
    }
    assert.equal(input, '/api/proxy?url=video');
    return new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'video/mp4', 'content-length': '3' },
    });
  });

  render(React.createElement(Home));
  fireEvent.change(screen.getByRole('textbox', { name: 'Video link or share text' }), { target: { value: 'https://www.tiktok.com/@creator/video/1234567890' } });
  fireEvent.click(screen.getByRole('button', { name: 'Download', exact: true }));
  await screen.findByRole('heading', { name: 'Toast video' });
  fireEvent.click(screen.getByRole('button', { name: /Download HD/ }));

  const successToast = await screen.findByText('HD download ready ✓ — check your Downloads.');
  assert.ok(successToast.closest('.toast-success'));
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.equal(clickMock.mock.callCount(), 1);
});
