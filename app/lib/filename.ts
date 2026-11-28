/** Helpers shared by the media routes for safe, browser-friendly download names. */

export function safeFilename(name: string | null | undefined, fallback: string): string {
  const raw = (name || '').replace(/[\r\n"\\/]+/g, ' ').trim() || fallback;
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[^\w.\- ]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80)
    .replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || fallback;
}

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_') || 'luna-download';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
