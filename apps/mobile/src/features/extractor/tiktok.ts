import type { ExtractResult, MediaItem } from "@/features/extractor/types";
import {
  decodeEscapes,
  findJsonAfterKey,
  unescapeUrl,
} from "@/features/extractor/utils";
import { MOBILE_UA } from "@/lib/constants";

// TikTok signs the video CDN URL against the session cookies it sets when
// serving the page (chiefly tt_chain_token). The downloader must replay them
// or the CDN responds 403 Access Denied.
const SESSION_COOKIES = [
  "tt_chain_token",
  "ttwid",
  "msToken",
  "tt_csrf_token",
  "s_v_web_id",
];

function parseSessionCookies(raw: string): string {
  if (!raw) return "";
  const found: string[] = [];
  for (const name of SESSION_COOKIES) {
    const match = raw.match(new RegExp(`(?:^|[;,])\\s*${name}=([^;,]+)`));
    if (match?.[1]) found.push(`${name}=${match[1]}`);
  }
  return found.join("; ");
}

function extractSessionCookies(response: Response): string {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  let raw = "";
  if (typeof headers.getSetCookie === "function") {
    try {
      raw = headers.getSetCookie().join(", ");
    } catch {
      raw = "";
    }
  }
  if (!raw) raw = headers.get("set-cookie") ?? headers.get("Set-Cookie") ?? "";
  return parseSessionCookies(raw);
}

function mergeCookies(...values: Array<string | undefined>): string {
  const merged = new Map<string, string>();
  for (const value of values) {
    if (!value) continue;
    const parsed = parseSessionCookies(value) || value;
    for (const part of parsed.split(";")) {
      const trimmed = part.trim();
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      merged.set(trimmed.slice(0, index), trimmed.slice(index + 1));
    }
  }
  return [...merged.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .join("; ");
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function findItemStruct(value: unknown, depth = 0): JsonRecord | null {
  if (depth > 8 || !value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findItemStruct(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = value as JsonRecord;
  const direct = asRecord(record.itemStruct);
  if (direct) return direct;
  if (record.video && record.author && (record.id || record.desc)) {
    return record;
  }
  for (const child of Object.values(record)) {
    const found = findItemStruct(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function urlFromPlayAddr(value: unknown): string | undefined {
  const str = asString(value);
  if (str) {
    const decoded = decodeEscapes(str);
    // Some embed payloads wrap a URL list as JSON inside the string.
    if (decoded.startsWith("[")) {
      try {
        const parsed = JSON.parse(decoded) as unknown[];
        const first = parsed.find((entry) => typeof entry === "string");
        if (typeof first === "string") return first;
      } catch {
        // Fall through and use the raw string.
      }
    }
    return decoded;
  }
  const record = asRecord(value);
  if (!record) return undefined;
  const urlList = asArray(record.UrlList ?? record.urlList ?? record.URLList);
  for (const entry of urlList) {
    if (typeof entry === "string") return entry;
  }
  const nested = record.PlayAddr ?? record.playAddr;
  if (nested && nested !== value) return urlFromPlayAddr(nested);
  return undefined;
}

function uniqueUrls(urls: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const url of urls) {
    if (!url) continue;
    const cleaned = unescapeUrl(url);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
  }
  return result;
}

function pickVideoUrls(video: JsonRecord): string[] {
  const bitrates = asArray(video.bitrateInfo);
  const ranked: { url: string; bitrate: number }[] = [];
  for (const entry of bitrates) {
    const record = asRecord(entry);
    if (!record) continue;
    const playAddr = asRecord(record.PlayAddr) ?? record;
    const url = urlFromPlayAddr(playAddr);
    if (url) {
      ranked.push({
        url,
        bitrate:
          typeof record.Bitrate === "number"
            ? record.Bitrate
            : typeof record.bitrate === "number"
              ? record.bitrate
              : 0,
      });
    }
  }
  ranked.sort((a, b) => b.bitrate - a.bitrate);
  return uniqueUrls([
    ...ranked.map((entry) => entry.url),
    urlFromPlayAddr(video.playAddr),
    urlFromPlayAddr(video.playAddrH264),
    urlFromPlayAddr(video.downloadAddr),
  ]);
}

function buildItemsFromStruct(item: JsonRecord): {
  items: MediaItem[];
  coverUrl?: string;
  author?: string;
  caption?: string;
} {
  const authorRecord = asRecord(item.author);
  const author =
    asString(authorRecord?.uniqueId) ?? asString(authorRecord?.nickname);
  const caption = asString(item.desc);
  const video = asRecord(item.video);

  const items: MediaItem[] = [];
  const imagePost = asRecord(item.imagePost);
  const images = asArray(imagePost?.images);
  const coverUrl =
    asString(video?.cover) ??
    asString(video?.originCover) ??
    asString(video?.dynamicCover);

  if (images.length > 0) {
    images.forEach((entry, index) => {
      const imageRecord = asRecord(entry);
      const imageUrlObj = asRecord(imageRecord?.imageURL);
      const urlList = uniqueUrls(
        asArray(
          imageUrlObj?.urlList ?? imageRecord?.urlList ?? imageRecord?.urls,
        ).filter((u): u is string => typeof u === "string" && u.length > 0),
      );
      const imageUrl = urlList[0];
      if (!imageUrl) return;
      const fallbackUrls = urlList.slice(1);
      items.push({
        id: `image-${index}`,
        kind: "image",
        url: imageUrl,
        extension: "jpg",
        mimeType: "image/jpeg",
        width:
          typeof imageRecord?.width === "number"
            ? imageRecord.width
            : undefined,
        height:
          typeof imageRecord?.height === "number"
            ? imageRecord.height
            : undefined,
        thumbnailUrl: imageUrl,
        title: asString(imagePost?.title) ?? caption,
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
    });

    const music = asRecord(item.music);
    const audioUrl =
      asString(music?.playUrl) ??
      asString(
        asRecord(music?.playUrl)?.urlList
          ? asArray(asRecord(music?.playUrl)?.urlList)[0]
          : undefined,
      );
    if (audioUrl) {
      const decodedAudio = unescapeUrl(audioUrl);
      const ext = decodedAudio.includes(".m4a") ? "m4a" : "mp3";
      items.push({
        id: "audio-track",
        kind: "audio",
        url: decodedAudio,
        extension: ext,
        mimeType: ext === "m4a" ? "audio/mp4" : "audio/mpeg",
        thumbnailUrl:
          asString(music?.coverLarge) ?? asString(music?.coverMedium),
        title: asString(music?.title) ?? caption,
        extraAudio: true,
      });
    }
  } else if (video) {
    const videoUrls = pickVideoUrls(video);
    const videoUrl = videoUrls[0];
    if (videoUrl) {
      const fallbackUrls = videoUrls.slice(1);
      items.push({
        id: "video-0",
        kind: "video",
        url: videoUrl,
        extension: "mp4",
        mimeType: "video/mp4",
        width: typeof video.width === "number" ? video.width : undefined,
        height: typeof video.height === "number" ? video.height : undefined,
        thumbnailUrl: coverUrl ? unescapeUrl(coverUrl) : undefined,
        title: caption,
        duration:
          typeof video.duration === "number" ? video.duration : undefined,
        hasAudio: true,
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
    }
  }

  // Fallback: some photo posts only carry music as a string under music.
  if (items.length > 0 && !items.some((i) => i.kind === "audio")) {
    const music = asRecord(item.music);
    const audioUrl = asString(music?.playUrl);
    if (audioUrl && asArray(imagePost?.images).length > 0) {
      const decoded = unescapeUrl(audioUrl);
      const ext = decoded.includes(".m4a") ? "m4a" : "mp3";
      items.push({
        id: "audio-track",
        kind: "audio",
        url: decoded,
        extension: ext,
        mimeType: ext === "m4a" ? "audio/mp4" : "audio/mpeg",
        thumbnailUrl: asString(music?.coverLarge),
        title: asString(music?.title) ?? caption,
        extraAudio: true,
      });
    }
  }

  return {
    items,
    coverUrl: coverUrl ? unescapeUrl(coverUrl) : items[0]?.thumbnailUrl,
    author,
    caption,
  };
}

function parsePage(html: string): {
  items: MediaItem[];
  coverUrl?: string;
  author?: string;
  caption?: string;
} {
  // Preferred path: parse the hydration JSON script.
  const scriptMatch = html.match(
    /<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (scriptMatch?.[1]) {
    try {
      const data = JSON.parse(scriptMatch[1]) as unknown;
      const item = findItemStruct(data);
      if (item) {
        const built = buildItemsFromStruct(item);
        if (built.items.length > 0) return built;
      }
    } catch {
      // Fall through to the regex path below.
    }
  }

  // Some responses carry the item directly as JSON.
  for (const key of ["itemStruct", "itemInfo"]) {
    const parsed = findJsonAfterKey(html, key);
    if (parsed) {
      const record = asRecord(parsed);
      const item =
        record?.itemStruct && asRecord(record.itemStruct)
          ? asRecord(record.itemStruct)
          : record?.itemInfo && asRecord(record.itemInfo)
            ? asRecord(asRecord(record.itemInfo)?.itemStruct)
            : record;
      if (item) {
        const built = buildItemsFromStruct(item);
        if (built.items.length > 0) return built;
      }
    }
  }

  // Last resort: raw regex over the page source.
  const decode = decodeEscapes;
  const items: MediaItem[] = [];
  const playAddr =
    html.match(/"playAddr":"([^"]+)"/)?.[1] ??
    html.match(/"downloadAddr":"([^"]+)"/)?.[1];
  const uniqueId = html.match(/"uniqueId":"([^"]+)"/)?.[1];
  const desc = html.match(/"desc":"([^"]*)"/)?.[1];
  const cover = html.match(/"cover":"([^"]+)"/)?.[1];

  const imagePost = findJsonAfterKey(html, "imagePost") as JsonRecord | null;
  const images = asArray(imagePost?.images);
  if (images.length > 0) {
    images.forEach((entry, index) => {
      const record = asRecord(entry);
      const imageUrl = asString(
        asRecord(record?.imageURL)?.urlList
          ? asArray(asRecord(record?.imageURL)?.urlList)[0]
          : record?.url,
      );
      if (!imageUrl) return;
      items.push({
        id: `image-${index}`,
        kind: "image",
        url: unescapeUrl(imageUrl),
        extension: "jpg",
        mimeType: "image/jpeg",
        thumbnailUrl: unescapeUrl(imageUrl),
        title: desc ? decode(desc) : undefined,
      });
    });
  }
  if (items.length === 0 && playAddr) {
    items.push({
      id: "video-0",
      kind: "video",
      url: unescapeUrl(playAddr),
      extension: "mp4",
      mimeType: "video/mp4",
      thumbnailUrl: cover ? unescapeUrl(cover) : undefined,
      title: desc ? decode(desc) : undefined,
      hasAudio: true,
    });
  }

  if (images.length > 0) {
    const music = findJsonAfterKey(html, "music") as JsonRecord | null;
    const audioUrl = asString(music?.playUrl);
    if (audioUrl) {
      const decodedAudio = unescapeUrl(audioUrl);
      const ext = decodedAudio.includes(".m4a") ? "m4a" : "mp3";
      items.push({
        id: "audio-track",
        kind: "audio",
        url: decodedAudio,
        extension: ext,
        mimeType: ext === "m4a" ? "audio/mp4" : "audio/mpeg",
        extraAudio: true,
        title: desc ? decode(desc) : undefined,
      });
    }
  }

  return {
    items,
    coverUrl: cover ? unescapeUrl(cover) : undefined,
    author: uniqueId,
    caption: desc ? decode(desc) : undefined,
  };
}

export function extractTikTokVideoId(url: string): string | null {
  return (
    url.match(/\/(?:video|photo)\/(\d{6,})/)?.[1] ??
    url.match(/[?&](?:v|video_id)=(\d{6,})/)?.[1] ??
    url.match(/\/v\/(\d{6,})/)?.[1] ??
    null
  );
}

async function fetchTikTokPage(url: string): Promise<{
  ok: boolean;
  status: number;
  html: string;
  cookies: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": MOBILE_UA,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
      },
      signal: controller.signal,
    });
    const cookies = extractSessionCookies(response);
    const html = await response.text();
    return { ok: response.ok, status: response.status, html, cookies };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("TikTok timed out. Check your connection and retry.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function extractTikTok(url: string): Promise<ExtractResult> {
  const attempts = [url];
  const videoId = extractTikTokVideoId(url);
  if (videoId) {
    const mobileFallback = `https://m.tiktok.com/v/${videoId}.html`;
    if (mobileFallback !== url) attempts.push(mobileFallback);
  }

  let lastError: Error | null = null;
  let accumulatedCookies = "";
  let resultWithoutChainCookie: ExtractResult | null = null;

  for (const attempt of attempts) {
    try {
      const page = await fetchTikTokPage(attempt);
      accumulatedCookies = mergeCookies(accumulatedCookies, page.cookies);
      if (!page.ok) {
        lastError = new Error(
          `TikTok fetch failed with status: ${page.status}`,
        );
        continue;
      }

      const parsed = parsePage(page.html);
      if (parsed.items.length === 0) continue;

      // The video CDN validates URLs against the page's tt_chain_token.
      // Prefer an attempt that supplied it, but keep the media as a last resort.
      const cookies = page.cookies || accumulatedCookies;
      const result: ExtractResult = {
        platform: "tiktok",
        sourceUrl: url,
        title: parsed.caption,
        author: parsed.author ?? "Unknown",
        caption: parsed.caption,
        coverUrl: parsed.coverUrl,
        cookies: cookies || undefined,
        items: parsed.items,
      };
      if (cookies.includes("tt_chain_token=")) return result;
      resultWithoutChainCookie ??= result;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  if (resultWithoutChainCookie) return resultWithoutChainCookie;
  if (lastError) throw lastError;
  throw new Error(
    "Could not find media in the TikTok page. The post may be private or region-locked.",
  );
}
