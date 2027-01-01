import { targetHeightForQuality } from "@/features/extractor/hls";
import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
} from "@/features/extractor/types";
import {
  extensionFromUrl,
  fetchWithTimeout,
  mimeFromExtension,
  unescapeUrl,
} from "@/features/extractor/utils";
import { MOBILE_UA } from "@/lib/constants";

type JsonRecord = Record<string, unknown>;

const GOOGLEBOT_UA =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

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

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function extractThreadsCode(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host.includes("threads.")) return null;
    const match = parsed.pathname.match(/\/(?:post|t|p)\/([A-Za-z0-9_-]{5,})/);
    if (match?.[1]) return match[1];
    return null;
  } catch {
    // Ignore malformed URLs.
  }
  return null;
}

function parseJsonScripts(html: string): unknown[] {
  const scripts: unknown[] = [];
  const regex =
    /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match = regex.exec(html);
  while (match) {
    const raw = match[1];
    if (raw) {
      try {
        scripts.push(JSON.parse(raw));
      } catch {
        // Ignore scripts that aren't plain JSON.
      }
    }
    match = regex.exec(html);
  }
  return scripts;
}

function findPost(roots: unknown[], code: string): JsonRecord | null {
  let candidate: JsonRecord | null = null;
  const stack = [...roots];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const value = stack.pop();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const entry of value) stack.push(entry);
      continue;
    }
    const record = value as JsonRecord;
    if (
      asString(record.code) === code &&
      typeof record.media_type === "number"
    ) {
      const hasMedia =
        asArray(record.video_versions).length > 0 ||
        asArray(record.carousel_media).length > 0 ||
        asArray(asRecord(record.image_versions2)?.candidates).length > 0;
      const existingHasMedia = candidate
        ? asArray(candidate.video_versions).length > 0 ||
          asArray(candidate.carousel_media).length > 0 ||
          asArray(asRecord(candidate.image_versions2)?.candidates).length > 0
        : false;
      if (!candidate || (hasMedia && !existingHasMedia)) {
        candidate = record;
      }
      if (hasMedia && asRecord(record.user)) return record;
    }
    for (const child of Object.values(record)) stack.push(child);
  }
  return candidate;
}

interface CandidateImage {
  url: string;
  width?: number;
  height?: number;
}

function imageCandidates(node: JsonRecord): CandidateImage[] {
  const versions = asRecord(node.image_versions2);
  const raw = [...asArray(versions?.candidates)];
  const extra = asRecord(node.image_versions);
  if (extra) raw.push(...asArray(extra.candidates));
  const seen = new Set<string>();
  const images: CandidateImage[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    const url = asString(record?.url);
    if (!record || !url) continue;
    const cleaned = unescapeUrl(url);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    images.push({
      url: cleaned,
      width: asNumber(record.width),
      height: asNumber(record.height),
    });
  }
  return images.sort((a, b) => {
    const aSize = (a.width ?? 0) * (a.height ?? 0);
    const bSize = (b.width ?? 0) * (b.height ?? 0);
    if (bSize !== aSize) return bSize - aSize;
    return (b.height ?? 0) - (a.height ?? 0);
  });
}

interface CandidateVideo {
  url: string;
  width?: number;
  height?: number;
}

function videoCandidates(node: JsonRecord): CandidateVideo[] {
  const raw = asArray(node.video_versions);
  const seen = new Set<string>();
  const videos: CandidateVideo[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    const url = asString(record?.url);
    if (!record || !url) continue;
    const cleaned = unescapeUrl(url);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    videos.push({
      url: cleaned,
      width: asNumber(record.width),
      height: asNumber(record.height),
    });
  }
  return videos.sort((a, b) => {
    const heightDiff = (b.height ?? 0) - (a.height ?? 0);
    if (heightDiff !== 0) return heightDiff;
    return (b.width ?? 0) - (a.width ?? 0);
  });
}

function selectVideo(
  videos: CandidateVideo[],
  options: ExtractOptions,
): CandidateVideo | null {
  if (videos.length === 0) return null;
  const target = targetHeightForQuality(options.videoQuality);
  const eligible = videos.filter(
    (video) => (video.height ?? 0) > 0 && (video.height ?? 0) <= target,
  );
  if (eligible.length > 0) return eligible[0] ?? null;
  return videos[videos.length - 1] ?? null;
}

function mediaItemsFromPost(
  post: JsonRecord,
  options: ExtractOptions,
): MediaItem[] {
  const carousel = asArray(post.carousel_media)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);
  const nodes = carousel.length > 0 ? carousel : [post];
  const items: MediaItem[] = [];

  nodes.forEach((node, index) => {
    const images = imageCandidates(node);
    const videos = videoCandidates(node);
    if (videos.length > 0) {
      const selected = selectVideo(videos, options);
      if (!selected) return;
      const fallbackUrls = videos
        .map((video) => video.url)
        .filter((url) => url !== selected.url);
      const cover = images[0]?.url;
      items.push({
        id: `video-${index}`,
        kind: "video",
        url: selected.url,
        extension: "mp4",
        mimeType: "video/mp4",
        width: selected.width,
        height: selected.height,
        thumbnailUrl: cover,
        hasAudio: true,
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
      return;
    }
    const image = images[0];
    if (image) {
      const fallbackUrls = images
        .map((entry) => entry.url)
        .filter((url) => url !== image.url);
      const extension = extensionFromUrl(image.url) ?? "jpg";
      items.push({
        id: `image-${index}`,
        kind: "image",
        url: image.url,
        extension,
        mimeType: mimeFromExtension(extension) ?? "image/jpeg",
        width: image.width,
        height: image.height,
        thumbnailUrl: image.url,
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
    }
  });

  return items;
}

function resultFromPost(
  post: JsonRecord,
  url: string,
  options: ExtractOptions,
): ExtractResult {
  const items = mediaItemsFromPost(post, options);
  if (items.length === 0) {
    throw new Error("No photos or videos were found in that Threads post.");
  }
  const user = asRecord(post.user);
  const author = asString(user?.username) ?? asString(user?.full_name);
  const caption = asString(asRecord(post.caption)?.text);
  const cover =
    items.find((item) => item.thumbnailUrl)?.thumbnailUrl ??
    imageCandidates(post)[0]?.url;
  return {
    platform: "threads",
    sourceUrl: url,
    title: caption,
    author,
    caption,
    coverUrl: cover,
    items,
  };
}

async function fetchThreadsHtml(
  url: string,
  userAgent: string,
): Promise<string> {
  let response: Response;
  try {
    response = await fetchWithTimeout(
      url,
      {
        headers: {
          "User-Agent": userAgent,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          Referer: "https://www.threads.com/",
        },
      },
      20_000,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        "The Threads request timed out. Check your connection and retry.",
      );
    }
    throw new Error("Couldn't reach Threads. Check your connection and retry.");
  }
  if (!response.ok) {
    throw new Error(`Threads fetch failed with status: ${response.status}`);
  }
  return response.text();
}

export async function extractThreads(
  url: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const code = extractThreadsCode(url);
  if (!code) {
    throw new Error("Could not determine the Threads post code from that URL.");
  }

  let lastError: unknown;
  for (const userAgent of [GOOGLEBOT_UA, MOBILE_UA]) {
    try {
      const html = await fetchThreadsHtml(url, userAgent);
      const scripts = parseJsonScripts(html);
      const post = findPost(scripts, code);
      if (post) return resultFromPost(post, url, options);
      lastError = new Error(
        "Couldn't read that Threads post. It may be private or unavailable.",
      );
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error(
    "Couldn't read that Threads post. It may be private or unavailable.",
  );
}
