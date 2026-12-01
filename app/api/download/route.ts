import { NextResponse } from 'next/server';
import { ultraigdl } from 'ultra-igdl';
import { instagramAuthOptions, normalizeInstagramPostUrl, parseInstagramPostTarget } from '../../lib/instagram';
import { fetchInstagramDirect, type InstagramDirectAttempt } from '../../lib/instagram-direct';
import { withInstagramDeadline } from '../../lib/instagram-deadline';
import { fetchInstagramEmbed, instagramMediaUrl, type InstagramEmbedAttempt } from '../../lib/instagram-embed';
import { fetchSnapInsta } from '../../lib/instagram-fallback';
import { resolveInstagramShareUrl } from '../../lib/instagram-share';

export const runtime = 'nodejs';
export const maxDuration = 60;

type MediaItem = {
  url?: string;
  type?: 'video' | 'image';
  thumbnail?: string;
};

type TikwmPayload = {
  code?: number;
  data?: {
    id?: string;
    title?: string;
    cover?: string;
    origin_cover?: string;
    play?: string;
    hdplay?: string;
    music?: string;
    author?: { unique_id?: string; nickname?: string };
  };
};

type DownloadResult = {
  code?: number;
  message?: string;
  retryAfterMs?: number;
  media?: MediaItem[];
  caption?: string;
  username?: string;
};

/** Successful lookups are cached briefly: a second tap on Download for the same
 * post should not repeat a 2 s round trip (and the CDN URL stays valid for hours). */
const IG_CACHE_TTL_MS = 5 * 60 * 1000;
const IG_CACHE_LIMIT = 50;
const igSuccessCache = new Map<string, { at: number; body: Record<string, unknown> }>();

function igCacheGet(key: string): Record<string, unknown> | null {
  const hit = igSuccessCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > IG_CACHE_TTL_MS) {
    igSuccessCache.delete(key);
    return null;
  }
  return hit.body;
}

function igCacheSet(key: string, body: Record<string, unknown>) {
  igSuccessCache.delete(key);
  igSuccessCache.set(key, { at: Date.now(), body });
  while (igSuccessCache.size > IG_CACHE_LIMIT) {
    const oldest = igSuccessCache.keys().next().value;
    if (oldest === undefined) break;
    igSuccessCache.delete(oldest);
  }
}

/** Drop every cached lookup (tests use it to keep cases independent). */
export function clearInstagramSuccessCache() {
  igSuccessCache.clear();
}

/** Resolve with the first task that finds media; null once all fail or the cap hits. */
async function firstInstagramSuccess<T>(tasks: Promise<T | null>[], timeoutMs: number): Promise<T | null> {
  if (tasks.length === 0) return null;
  return new Promise<T | null>((resolve) => {
    let settled = false;
    let remaining = tasks.length;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    for (const task of tasks) {
      task
        .then((value) => {
          if (value) finish(value);
          else if (--remaining === 0) finish(null);
        })
        .catch(() => {
          if (--remaining === 0) finish(null);
        });
    }
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawUrl: string = typeof body?.url === 'string' ? body.url : '';

    if (!rawUrl) {
      return NextResponse.json({ error: 'Please provide a valid link.' }, { status: 400 });
    }

    // TikTok branch — keep Instagram untouched but allow direct TikTok via same endpoint
    let isTikTok = false;
    try {
      const u = new URL(rawUrl);
      const h = u.hostname.toLowerCase();
      if (h === 'tiktok.com' || h.endsWith('.tiktok.com')) isTikTok = true;
    } catch {}
    if (!isTikTok && rawUrl.includes('tiktok.com')) isTikTok = true;

    if (isTikTok) {
      try {
        const res = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(rawUrl)}&hd=1`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
            Accept: 'application/json',
            Referer: 'https://www.tikwm.com/',
          },
        });
        const data = (await res.json().catch(() => null)) as TikwmPayload | null;
        if (data?.code === 0 && data?.data) {
          let hd = data.data.hdplay || data.data.play;
          let music = data.data.music;
          const cover = data.data.cover || data.data.origin_cover || '';
          const title = data.data.title || '';
          const author = data.data.author?.nickname || data.data.author?.unique_id || data.data.author || '';
          if (typeof hd === 'string' && hd.startsWith('//')) hd = 'https:' + hd;
          if (typeof music === 'string' && music.startsWith('//')) music = 'https:' + music;
          if (hd) {
            return NextResponse.json({
              success: true,
              mediaUrl: hd,
              mp3Url: typeof music === 'string' ? music : null,
              mediaType: 'video',
              title: typeof title === 'string' ? title : '',
              author: typeof author === 'string' ? author : '',
              thumbnail: typeof cover === 'string' ? cover : '',
            });
          }
        }
      } catch {}
      // fall through to Instagram error handling if TikWM fails — let tiktok/info handle it, but return helpful error
      return NextResponse.json({ error: 'Could not extract TikTok video. Try via TikTok button or check link.' }, { status: 502 });
    }

    let cleanUrl = normalizeInstagramPostUrl(rawUrl);
    if (!cleanUrl) {
      return NextResponse.json(
        { error: 'Please provide a valid Instagram reel or post link.' },
        { status: 400 },
      );
    }

    if (new URL(cleanUrl).pathname.toLowerCase().startsWith('/share/')) {
      const resolved = await resolveInstagramShareUrl(cleanUrl);
      if (!resolved) {
        return NextResponse.json(
          { error: 'Could not open this Instagram share link. Try copying the direct post or reel link.' },
          { status: 502 },
        );
      }
      cleanUrl = resolved;
    }

    let auth;
    try {
      auth = instagramAuthOptions();
    } catch {
      return NextResponse.json(
        { error: 'Instagram session configuration is invalid. Check IG_COOKIES or IG_SESSION_ID.' },
        { status: 503 },
      );
    }
    const hasSession = Boolean(auth.cookies || auth.sessionId);

    const cached = igCacheGet(cleanUrl);
    if (cached) return NextResponse.json(cached);

    // The whole lookup shares one budget so a failing link cannot keep the UI
    // waiting while path after path times out.
    const startedAt = Date.now();
    const outOfTime = () => Date.now() - startedAt > 3000;

    const embedAttempts: InstagramEmbedAttempt[] = [];
    const directAttempts: InstagramDirectAttempt[] = [];
    let sessionInvalid = false;
    let gated = false;
    let rateLimited = false;
    let extractorFailed = false;
    // Written from inside the pending extractor request, read after it settles.
    const extractorState: { result: DownloadResult | null } = { result: null };

    const logFailure = () => {
      const primaryCode = Number(extractorState.result?.code);
      console.info('[instagram] lookup failed', {
        primary: Number.isInteger(primaryCode) ? primaryCode : 'unknown',
        extractorFailed,
        sessionConfigured: hasSession,
        sessionInvalid,
        gated,
        embedAttempts,
        directAttempts,
      });
    };

    // Every lookup path starts at the same moment and the first real answer wins.
    // The old version ran them strictly one after another, so it paid up to 9-15 s
    // for the extractor before the fast public embed was even tried. That queue was
    // the reason Instagram downloads sat on a spinner before starting.
    const asSuccess = (result: DownloadResult): { body: Record<string, unknown> } | null => {
      const built = buildBody(result, cleanUrl);
      return built.status === 200 ? { body: built.body } : null;
    };

    const extractorTask = withInstagramDeadline(
      (async () => {
        const ig = new ultraigdl({ cache: false, retries: 0, timeoutMs: 3500, ...auth });
        let extracted: DownloadResult = await ig.download(cleanUrl);
        if (extracted?.code === 503 && extracted.retryAfterMs) {
          await new Promise((r) => setTimeout(r, Math.min(extracted.retryAfterMs!, 2500)));
          extracted = await ig.download(cleanUrl);
        }
        return extracted;
      })(),
      3500,
    )
      .then((result) => {
        extractorState.result = result;
        return asSuccess(result);
      })
      .catch(() => {
        extractorFailed = true;
        return null;
      });

    // Fast paths must not wait for a slow extractor. Give it a moment, then start
    // the public embed alongside it — whichever finds media first wins. Hard
    // refusals (429 / a real private post) still short-circuit with no extra calls.
    const HEDGE_MS = 250;
    const early = await Promise.race([
      extractorTask.then((value) => ({ settled: true as const, value })),
      new Promise<{ settled: false; value: null }>((resolve) =>
        setTimeout(() => resolve({ settled: false, value: null }), HEDGE_MS),
      ),
    ]);

    if (early.settled) {
      if (early.value) {
        igCacheSet(cleanUrl, early.value.body);
        return NextResponse.json(early.value.body);
      }
      const earlyCode = Number(extractorState.result?.code);
      const earlyGeneric = earlyCode === 403 && extractorState.result?.message === 'Private account';
      if (earlyCode === 429) {
        logFailure();
        return NextResponse.json(
          { error: 'Instagram is rate-limiting requests. Please try again later.' },
          { status: 429 },
        );
      }
      if (earlyCode === 403 && !earlyGeneric) {
        logFailure();
        return NextResponse.json(
          { error: 'This Instagram post is private, restricted, or unavailable.' },
          { status: 403 },
        );
      }
    }

    const publicEmbedTask = fetchInstagramEmbed(cleanUrl, {}, (a) => embedAttempts.push(a), {
      mode: 'public',
      timeoutMs: 6000,
      perRequestTimeoutMs: 2000,
    }).then((media) =>
      media ? asSuccess({ code: 200, media: [media], caption: media.caption, username: media.username }) : null,
    );

    const winner = await firstInstagramSuccess([extractorTask, publicEmbedTask], 6000);
    if (winner) {
      igCacheSet(cleanUrl, winner.body);
      return NextResponse.json(winner.body);
    }

    // A 429 from the embed means Instagram is throttling this server; probing
    // further only makes the throttle worse.
    if (embedAttempts.some((attempt) => attempt.status === 429)) {
      logFailure();
      return NextResponse.json(
        { error: 'Instagram is rate-limiting requests. Please try again later.' },
        { status: 429 },
      );
    }

    // 2. Direct 2026 lookup (hard-capped so it cannot restart the wait)
    const directEmpty: {
      media: null;
      sessionInvalid: boolean;
      gated: boolean;
      rateLimited: boolean;
    } = { media: null, sessionInvalid: false, gated: false, rateLimited: false };
    const direct = outOfTime()
      ? directEmpty
      : await Promise.race([
          fetchInstagramDirect(cleanUrl, auth, (a) => directAttempts.push(a)).catch(() => directEmpty),
          new Promise<typeof directEmpty>((resolve) => setTimeout(() => resolve(directEmpty), 2000)),
        ]);
    sessionInvalid = direct.sessionInvalid;
    gated = direct.gated;
    rateLimited = direct.rateLimited;
    if (direct.media) {
      const success = asSuccess({
        code: 200,
        media: [direct.media],
        caption: direct.media.caption,
        username: direct.media.username,
      });
      if (success) {
        igCacheSet(cleanUrl, success.body);
        return NextResponse.json(success.body);
      }
    }
    if (rateLimited) {
      logFailure();
      return NextResponse.json(
        { error: 'Instagram is rate-limiting requests. Please try again later.' },
        { status: 429 },
      );
    }

    // 3. Authenticated embeds (only after the cookie-free path failed).
    if (hasSession && !sessionInvalid && !outOfTime()) {
      const media = await fetchInstagramEmbed(cleanUrl, auth, (a) => embedAttempts.push(a), {
        mode: 'authenticated',
        timeoutMs: 5000,
        perRequestTimeoutMs: 2500,
      });
      if (media) {
        const success = asSuccess({ code: 200, media: [media], caption: media.caption, username: media.username });
        if (success) {
          igCacheSet(cleanUrl, success.body);
          return NextResponse.json(success.body);
        }
      }
    }

    // 4. Third-party fallback, cookie-free lookups only. Capped like the direct
    // lookup: it must never be able to restart the wait on its own.
    if (!hasSession && !outOfTime()) {
      const fallback = await Promise.race([
        fetchSnapInsta(cleanUrl).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (fallback) {
        const success = asSuccess({ code: 200, media: [fallback] });
        if (success) {
          igCacheSet(cleanUrl, success.body);
          return NextResponse.json(success.body);
        }
      }
    }

    const code = Number(extractorState.result?.code);

    if (rateLimited || embedAttempts.some((attempt) => attempt.status === 429)) {
      logFailure();
      return NextResponse.json(
        { error: 'Instagram is rate-limiting requests. Please try again later.' },
        { status: 429 },
      );
    }

    logFailure();

    if (code === 429) {
      return NextResponse.json(
        { error: 'Instagram is rate-limiting requests. Please try again later.' },
        { status: 429 },
      );
    }
    if (sessionInvalid) {
      return NextResponse.json(
        {
          error:
            'Instagram did not provide a downloadable file. The configured Instagram session appears to have expired or been logged out.',
        },
        { status: 502 },
      );
    }
    if (code === 403 || (gated && !hasSession)) {
      return NextResponse.json(
        { error: 'This Instagram post is private, restricted, or unavailable.' },
        { status: 403 },
      );
    }
    if (code === 404 || gated) {
      return NextResponse.json(
        {
          error:
            'Instagram did not provide a downloadable file. The post may be unavailable, the server session may have expired, or Instagram may be blocking the request.',
        },
        { status: 502 },
      );
    }
    return NextResponse.json(
      { error: 'Could not read this Instagram post. Please try again later.' },
      { status: 502 },
    );
  } catch {
    return NextResponse.json(
      { error: 'Something went wrong while reading that Instagram link.' },
      { status: 500 },
    );
  }
}

function buildBody(result: DownloadResult, url: string): { status: number; body: Record<string, unknown> } {
  const media: MediaItem[] = (Array.isArray(result?.media) ? result.media : []).filter((item) =>
    instagramMediaUrl(item?.url),
  );

  const target = parseInstagramPostTarget(url);
  const videoOnly = target ? target.videoOnly : /^\/(?:reel|tv)\//i.test(new URL(url).pathname);

  const video =
    media.find((item) => item?.type === 'video' && item?.url) ||
    media.find(
      (item) => item?.type !== 'image' && typeof item?.url === 'string' && /\.mp4(?:[?#]|$)/i.test(item.url),
    );
  const chosen = video || (!videoOnly ? media.find((item) => item?.type === 'image' && item?.url) : undefined);

  if (!chosen?.url) {
    return { status: 404, body: { error: 'No downloadable video was found for this post.' } };
  }

  const safeUrl = instagramMediaUrl(chosen.url);
  if (!safeUrl) {
    return { status: 404, body: { error: 'No downloadable video was found for this post.' } };
  }

  const type = chosen.type || (video ? 'video' : 'image');
  const thumbnail = instagramMediaUrl(chosen.thumbnail) || (type === 'image' ? safeUrl : '') || '';
  const extension = type === 'image' ? 'jpg' : 'mp4';

  return {
    status: 200,
    body: {
      success: true,
      mediaUrl: safeUrl,
      downloadUrl: `/api/proxy?url=${encodeURIComponent(safeUrl)}&kind=${type}&filename=luna-instagram.${extension}`,
      mediaType: type,
      extension,
      thumbnail,
      caption: typeof result?.caption === 'string' ? result.caption : '',
      username: typeof result?.username === 'string' ? result.username : '',
    },
  };
}
