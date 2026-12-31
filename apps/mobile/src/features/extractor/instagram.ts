import type {
  ExtractResult,
  MediaItem,
  Platform,
} from "@/features/extractor/types";
import { findJsonAfterKey, unescapeUrl } from "@/features/extractor/utils";
import { MOBILE_UA } from "@/lib/constants";
import { getSettings } from "@/stores/settingsStore";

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

function extractShortcode(url: string): string | null {
  return (
    url.match(/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/)?.[1] ??
    url.match(/instagram\.com\/share\/([A-Za-z0-9_-]+)/)?.[1] ??
    null
  );
}

function extractStoryParts(
  url: string,
): { username?: string; storyId: string } | null {
  const match = url.match(/instagram\.com\/stories\/([^/?#]+)\/([^/?#]+)/);
  if (match) return { username: match[1], storyId: match[2] };
  const single = url.match(/instagram\.com\/stories\/([^/?#]+)/);
  if (single && /^\d+$/.test(single[1])) {
    return { storyId: single[1] };
  }
  return null;
}

const SHORTCODE_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function shortcodeToMediaId(shortcode: string): string | null {
  let value = 0n;
  for (const char of shortcode) {
    const index = SHORTCODE_ALPHABET.indexOf(char);
    if (index === -1) return null;
    value = value * 64n + BigInt(index);
  }
  return value > 0n ? value.toString() : null;
}

async function fetchText(
  url: string,
  options?: { cookie?: string; headers?: Record<string, string> },
): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const headers: Record<string, string> = {
      "User-Agent": MOBILE_UA,
      Accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.5",
      ...options?.headers,
    };
    if (options?.cookie) {
      headers.Cookie =
        options.cookie.includes("=") || options.cookie.includes(";")
          ? options.cookie
          : `sessionid=${options.cookie}`;
    }
    const response = await fetch(url, {
      headers,
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(
  url: string,
  options?: { cookie?: string; headers?: Record<string, string> },
): Promise<unknown | null> {
  const text = await fetchText(url, options);
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function extractJsonStringValue(html: string, key: string): unknown | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`"${escaped}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`).exec(
    html,
  );
  if (!match?.[1]) return null;
  try {
    const unescaped = JSON.parse(`"${match[1]}"`) as string;
    return JSON.parse(unescaped) as unknown;
  } catch {
    return null;
  }
}

function findMediaNode(value: unknown, depth = 0): JsonRecord | null {
  if (depth > 9 || !value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findMediaNode(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = value as JsonRecord;
  if (
    record.display_url ||
    record.video_url ||
    record.display_resources ||
    record.video_versions ||
    record.edge_sidecar_to_children
  ) {
    return record;
  }
  for (const child of Object.values(record)) {
    const found = findMediaNode(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function extractAudioUrlFromNode(value: unknown, depth = 0): string | null {
  if (depth > 6 || !value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = extractAudioUrlFromNode(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = value as JsonRecord;
  for (const key of [
    "audio_url",
    "audioUrl",
    "music_url",
    "musicUrl",
    "original_sound_url",
  ]) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.startsWith("http")) {
      return candidate;
    }
  }
  const musicInfo = asRecord(record.music_info);
  const music = asRecord(musicInfo?.music);
  const musicAudio = asString(music?.audio_url);
  if (musicAudio) return musicAudio;
  for (const child of Object.values(record)) {
    const found = extractAudioUrlFromNode(child, depth + 1);
    if (found) return found;
  }
  return null;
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

function pickImageUrls(node: JsonRecord): string[] {
  const resources = asArray(node.display_resources)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);
  if (resources.length > 0) {
    const sorted = [...resources].sort(
      (a, b) =>
        (typeof b.width === "number" ? b.width : 0) -
        (typeof a.width === "number" ? a.width : 0),
    );
    const urls = uniqueUrls(sorted.map((entry) => asString(entry.src)));
    if (urls.length > 0) return urls;
  }
  const candidates = asArray(asRecord(node.image_versions2)?.candidates)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);
  if (candidates.length > 0) {
    const sorted = [...candidates].sort(
      (a, b) =>
        (typeof b.width === "number" ? b.width : 0) -
        (typeof a.width === "number" ? a.width : 0),
    );
    const urls = uniqueUrls(sorted.map((entry) => asString(entry.url)));
    if (urls.length > 0) return urls;
  }
  return uniqueUrls([asString(node.display_url)]);
}

function pickVideoUrls(node: JsonRecord): string[] {
  const versions = asArray(node.video_versions)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);
  const sorted = [...versions].sort(
    (a, b) =>
      (typeof b.height === "number" ? b.height : 0) -
      (typeof a.height === "number" ? a.height : 0),
  );
  return uniqueUrls([
    ...sorted.map((entry) => asString(entry.url)),
    asString(node.video_url),
  ]);
}

function collectAudioUrl(node: JsonRecord): string | null {
  const direct = extractAudioUrlFromNode(node);
  return direct ? unescapeUrl(direct) : null;
}

function itemsFromNode(node: JsonRecord): MediaItem[] {
  const sidecar = asRecord(node.edge_sidecar_to_children);
  const children = asArray(sidecar?.edges)
    .map((edge) => asRecord(asRecord(edge)?.node))
    .filter((entry): entry is JsonRecord => !!entry);
  const carousel = asArray(node.carousel_media)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);

  const nodes =
    children.length > 0 ? children : carousel.length > 0 ? carousel : [node];

  const items: MediaItem[] = [];
  nodes.forEach((child, index) => {
    const videoUrls = pickVideoUrls(child);
    const videoUrl = videoUrls[0];
    const isVideo =
      !!videoUrl || child.is_video === true || child.media_type === 2;
    if (isVideo && videoUrl) {
      const imageUrls = pickImageUrls(child);
      const cover = imageUrls[0];
      const fallbackUrls = videoUrls.slice(1);
      items.push({
        id: `video-${index}`,
        kind: "video",
        url: videoUrl,
        extension: "mp4",
        mimeType: "video/mp4",
        width:
          typeof child.dimensions === "object" &&
          child.dimensions &&
          typeof (child.dimensions as JsonRecord).width === "number"
            ? ((child.dimensions as JsonRecord).width as number)
            : typeof child.width === "number"
              ? child.width
              : undefined,
        height:
          typeof child.dimensions === "object" &&
          child.dimensions &&
          typeof (child.dimensions as JsonRecord).height === "number"
            ? ((child.dimensions as JsonRecord).height as number)
            : typeof child.height === "number"
              ? child.height
              : undefined,
        thumbnailUrl: cover,
        hasAudio: true,
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
      return;
    }
    const imageUrls = pickImageUrls(child);
    const imageUrl = imageUrls[0];
    if (imageUrl) {
      const fallbackUrls = imageUrls.slice(1);
      items.push({
        id: `image-${index}`,
        kind: "image",
        url: imageUrl,
        extension: "jpg",
        mimeType: "image/jpeg",
        width:
          typeof child.width === "number"
            ? child.width
            : typeof asRecord(child.dimensions)?.width === "number"
              ? (asRecord(child.dimensions)?.width as number)
              : undefined,
        height:
          typeof child.height === "number"
            ? child.height
            : typeof asRecord(child.dimensions)?.height === "number"
              ? (asRecord(child.dimensions)?.height as number)
              : undefined,
        thumbnailUrl: imageUrl,
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
    }
  });

  const audioUrl = collectAudioUrl(node);
  if (audioUrl && items.length > 0) {
    const ext = audioUrl.includes(".m4a") ? "m4a" : "mp3";
    const hasImages = items.some((item) => item.kind === "image");
    items.push({
      id: "audio-track",
      kind: "audio",
      url: audioUrl,
      extension: ext,
      mimeType: ext === "m4a" ? "audio/mp4" : "audio/mpeg",
      // Attach the track to photo posts/carousels. For video posts the video
      // already carries sound, but keeping the audio as a standalone item
      // still enables audio-only downloads without a resolver.
      extraAudio: hasImages,
      title: "Audio",
    });
  }

  return items;
}

function resultFromNode(
  node: JsonRecord,
  url: string,
  platform: Platform,
): ExtractResult {
  const items = itemsFromNode(node);
  const owner = asRecord(node.owner) ?? asRecord(node.user);
  const author =
    asString(owner?.username) ??
    asString(node.username) ??
    asString(asRecord(node.user)?.username);
  const caption =
    asString(asRecord(node.caption)?.text) ??
    asString(
      asRecord(
        asRecord(asArray(asRecord(node.edge_media_to_caption)?.edges)[0])?.node,
      )?.text,
    ) ??
    asString(node.title);
  const coverUrl =
    pickImageUrls(node)[0] ??
    items.find((item) => item.thumbnailUrl)?.thumbnailUrl;
  return {
    platform,
    sourceUrl: url,
    title: caption,
    author,
    caption,
    coverUrl,
    items,
  };
}

function parseEmbedHtml(html: string): JsonRecord | null {
  const candidates: unknown[] = [];

  const contextJson = extractJsonStringValue(html, "contextJSON");
  if (contextJson) candidates.push(contextJson);

  for (const key of ["shortcode_media", "xdt_shortcode_media", "gql_data"]) {
    const parsed = findJsonAfterKey(html, key);
    if (parsed) candidates.push(parsed);
  }

  const extraMatch = html.match(
    /__additionalDataLoaded\([^,]+,\s*(\{[\s\S]*?\})\);/,
  );
  if (extraMatch?.[1]) {
    try {
      candidates.push(JSON.parse(extraMatch[1]) as unknown);
    } catch {
      // Ignore and try other candidates.
    }
  }

  for (const candidate of candidates) {
    const node = findMediaNode(candidate);
    if (node) return node;
  }
  return null;
}

function parseApiItem(item: JsonRecord): JsonRecord {
  // API items have carousel_media and image_versions2/video_versions, which
  // itemsFromNode already understands.
  return item;
}

async function extractInstagramWithApi(
  url: string,
  platform: Platform,
  shortcode: string | null,
  cookie: string | undefined,
): Promise<ExtractResult | null> {
  if (!cookie || !shortcode) return null;
  const mediaId = shortcodeToMediaId(shortcode);
  if (!mediaId) return null;

  const data = await fetchJson(
    `https://www.instagram.com/api/v1/media/${mediaId}/info/`,
    {
      cookie,
      headers: {
        "X-IG-App-ID": "936619743392459",
        Accept: "application/json",
      },
    },
  );
  const items = asArray(asRecord(data)?.items);
  const item = asRecord(items[0]);
  if (!item) return null;
  const result = resultFromNode(parseApiItem(item), url, platform);
  if (result.items.length > 0) return result;
  return null;
}

async function extractInstagramStory(
  url: string,
  cookie: string | undefined,
): Promise<ExtractResult> {
  if (!cookie) {
    throw new Error(
      "Instagram stories need your Instagram session cookie. Add it in Settings > Instagram session.",
    );
  }
  const parts = extractStoryParts(url);
  if (!parts) {
    throw new Error("Could not determine the Instagram story from that URL.");
  }

  const headers = {
    "X-IG-App-ID": "936619743392459",
    Accept: "application/json",
  };

  // Try the direct media info endpoint first.
  const mediaData = await fetchJson(
    `https://www.instagram.com/api/v1/media/${parts.storyId}/info/`,
    { cookie, headers },
  );
  const mediaItem = asRecord(asArray(asRecord(mediaData)?.items)[0]);
  if (mediaItem) {
    const result = resultFromNode(mediaItem, url, "instagram-story");
    if (result.items.length > 0) return result;
  }

  if (parts.username) {
    const profile = await fetchJson(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(parts.username)}`,
      { cookie, headers },
    );
    const userId = asString(
      asRecord(asRecord(asRecord(profile)?.data)?.user)?.id,
    );
    if (userId) {
      const reels = await fetchJson(
        `https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(userId)}`,
        { cookie, headers },
      );
      const reelsList = asArray(
        asRecord(asArray(asRecord(reels)?.reels_media)[0])?.items,
      );
      const matching =
        reelsList.find(
          (entry) =>
            asString(asRecord(entry)?.pk) === parts.storyId ||
            asString(asRecord(entry)?.id)?.startsWith(parts.storyId),
        ) ?? reelsList[0];
      const story = asRecord(matching);
      if (story) {
        const result = resultFromNode(story, url, "instagram-story");
        if (result.items.length > 0) return result;
      }
    }
  }

  throw new Error(
    "Couldn't load that Instagram story. Make sure the session cookie is fresh and the story is still active.",
  );
}

export async function extractInstagramPublic(
  url: string,
  platform: Platform,
): Promise<ExtractResult> {
  const settings = getSettings();
  const cookie = settings.instagramCookie.trim() || undefined;

  if (platform === "instagram-story") {
    return await extractInstagramStory(url, cookie);
  }

  const shortcode = extractShortcode(url);
  if (!shortcode) {
    throw new Error("Could not determine the Instagram post ID from that URL.");
  }

  // With a session cookie the private API returns complete carousels,
  // images, and audio metadata.
  if (cookie) {
    const apiResult = await extractInstagramWithApi(
      url,
      platform,
      shortcode,
      cookie,
    ).catch(() => null);
    if (apiResult) return apiResult;
  }

  const embedUrls = [
    `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
    `https://www.instagram.com/p/${shortcode}/embed/`,
  ];
  if (url.includes("/reel/") || url.includes("/reels/")) {
    embedUrls.push(
      `https://www.instagram.com/reel/${shortcode}/embed/captioned/`,
      `https://www.instagram.com/reel/${shortcode}/embed/`,
    );
  }

  for (const embedUrl of embedUrls) {
    const html = await fetchText(embedUrl, { cookie });
    if (!html) continue;

    const node = parseEmbedHtml(html);
    if (node) {
      const result = resultFromNode(node, url, platform);
      if (result.items.length > 0) return result;
    }

    // Regex fallback for responses the structured parser can't understand.
    const videoMatch = html.match(/"video_url\\?":\s*\\?"(https:[^"]+)"/);
    const displayMatch = html.match(/"display_url\\?":\s*\\?"(https:[^"]+)"/);
    const authorMatch = html.match(/"username\\?":\s*\\?"([^"\\]+)/);

    const items: MediaItem[] = [];
    if (videoMatch?.[1]) {
      items.push({
        id: "video-0",
        kind: "video",
        url: unescapeUrl(videoMatch[1]),
        extension: "mp4",
        mimeType: "video/mp4",
        thumbnailUrl: displayMatch?.[1]
          ? unescapeUrl(displayMatch[1])
          : undefined,
        hasAudio: true,
      });
    } else if (displayMatch?.[1]) {
      items.push({
        id: "image-0",
        kind: "image",
        url: unescapeUrl(displayMatch[1]),
        extension: "jpg",
        mimeType: "image/jpeg",
        thumbnailUrl: unescapeUrl(displayMatch[1]),
      });
    }

    if (items.length > 0) {
      return {
        platform,
        sourceUrl: url,
        author: authorMatch?.[1],
        coverUrl: items[0].thumbnailUrl,
        items,
      };
    }
  }

  throw new Error(
    "Could not find media in that Instagram post. It may be private, deleted, or Instagram is blocking anonymous access.",
  );
}
