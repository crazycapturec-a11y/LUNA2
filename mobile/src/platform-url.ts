export type SocialPlatform = 'TikTok' | 'Instagram';

/** Extract a supported TikTok or Instagram URL from a link or share message. */
export function findSupportedLink(input: string): { platform: SocialPlatform; url: string } | null {
  const candidates = input.match(/https?:\/\/[^\s<>"'()\[\]]+/gi) ?? [];

  for (const candidate of candidates) {
    try {
      const cleaned = candidate
        .replace(/[),.!?;\\]}'"`]+$/, '')
        .replace(/^['"`]+/, '');
      const url = new URL(cleaned);
      if (url.username || url.password || url.port) continue;

      const host = url.hostname.toLowerCase();
      let platform: SocialPlatform | null = null;
      if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) platform = 'TikTok';
      else if (['instagram.com', 'www.instagram.com', 'm.instagram.com', 'instagr.am', 'www.instagr.am'].includes(host)) {
        platform = 'Instagram';
      }
      if (!platform) continue;

      url.protocol = 'https:';
      url.hash = '';
      return { platform, url: url.href };
    } catch {
      // Ignore non-URL text and keep checking other links in the share message.
    }
  }

  return null;
}
