export function normalizeApiBase(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid website address, such as https://your-luna-domain.com.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Use an http or https website address.');
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) {
    throw new Error('Enter only the website origin, such as https://your-luna-domain.com.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const loopback =
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '::1' ||
    hostname === '0.0.0.0' ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname);
  if (loopback) throw new Error('Use a reachable website or LAN address, not localhost.');

  return parsed.origin;
}

export function apiUrl(base: string, path: string): string {
  const normalized = normalizeApiBase(base);
  if (!normalized) throw new Error('Connect the LUNA website in Settings first.');
  return new URL(path, `${normalized}/`).toString();
}

export function mediaUrl(base: string, value: string | null | undefined): string {
  if (!value) return '';
  if (value.startsWith('//')) return `https:${value}`;
  if (/^https?:\/\//i.test(value)) return value;
  return apiUrl(base, value);
}
