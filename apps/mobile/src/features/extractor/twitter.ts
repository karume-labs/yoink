import type { ExtractResult, MediaItem } from "@/features/extractor/types";
import {
  extensionFromUrl,
  mimeFromExtension,
  unescapeUrl,
} from "@/features/extractor/utils";
import { MOBILE_UA } from "@/lib/constants";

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

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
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

export function extractTweetId(url: string): string | null {
  return (
    url.match(/(?:twitter\.com|x\.com)\/[^/]+\/status\/(\d+)/)?.[1] ?? null
  );
}

/**
 * The syndication endpoint expects a token derived from the tweet id
 * (the same formula used by Twitter's embed widgets).
 */
function syndicationToken(tweetId: string): string {
  return ((Number(tweetId) / 1e15) * Math.PI)
    .toString(36)
    .replace(/(0+|\.)/g, "");
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs = 20_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function extractFromSyndication(
  url: string,
  tweetId: string,
): Promise<ExtractResult> {
  const token = syndicationToken(tweetId);
  const response = await fetchWithTimeout(
    `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&lang=en&token=${encodeURIComponent(token)}`,
    {
      headers: {
        "User-Agent": MOBILE_UA,
        Accept: "application/json",
        "Accept-Language": "en-US,en;q=0.9",
        Referer: "https://platform.twitter.com/",
      },
    },
  );
  if (!response.ok) {
    throw new Error(`X/Twitter fetch failed with status: ${response.status}`);
  }
  const data = (await response.json()) as JsonRecord;

  const user = asRecord(data.user);
  const author =
    asString(user?.screen_name) ?? asString(user?.name) ?? undefined;
  const title = asString(data.text);

  const items: MediaItem[] = [];
  const seen = new Set<string>();

  const mediaDetails = asArray(data.mediaDetails)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);

  mediaDetails.forEach((media, index) => {
    const type = asString(media.type);
    if (type === "photo") {
      const photoUrl =
        asString(media.media_url_https) ?? asString(media.media_url);
      if (!photoUrl) return;
      const cleaned = unescapeUrl(photoUrl);
      if (seen.has(cleaned)) return;
      seen.add(cleaned);
      items.push({
        id: `image-${index}`,
        kind: "image",
        url: cleaned,
        extension: extensionFromUrl(cleaned) ?? "jpg",
        mimeType: mimeFromExtension(extensionFromUrl(cleaned) ?? "jpg"),
        thumbnailUrl: cleaned,
        width: asNumber(asRecord(media.original_info)?.width),
        height: asNumber(asRecord(media.original_info)?.height),
      });
      return;
    }

    const videoInfo = asRecord(media.video_info);
    const variants = asArray(videoInfo?.variants)
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => !!entry)
      .filter((entry) => {
        const variantUrl = asString(entry.url) ?? "";
        const contentType = asString(entry.content_type) ?? "";
        return (
          variantUrl.length > 0 &&
          !variantUrl.includes(".m3u8") &&
          (contentType.includes("mp4") || variantUrl.includes(".mp4"))
        );
      })
      .sort((a, b) => (asNumber(b.bitrate) ?? 0) - (asNumber(a.bitrate) ?? 0));
    const variantUrls = uniqueUrls(
      variants.map((entry) => asString(entry.url)),
    );
    const cleaned = variantUrls[0];
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    const fallbackUrls = variantUrls.slice(1);
    const thumbnail =
      asString(media.media_url_https) ?? asString(media.media_url);
    items.push({
      id: `video-${index}`,
      kind: "video",
      url: cleaned,
      extension: extensionFromUrl(cleaned) ?? "mp4",
      mimeType: "video/mp4",
      thumbnailUrl: thumbnail ? unescapeUrl(thumbnail) : undefined,
      width: asNumber(asRecord(videoInfo)?.aspect_ratio)
        ? undefined
        : asNumber(asRecord(media.original_info)?.width),
      height: asNumber(asRecord(media.original_info)?.height),
      hasAudio: true,
      ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
    });
  });

  // Some payloads expose photos separately without mediaDetails.
  if (items.length === 0) {
    asArray(data.photos)
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => !!entry)
      .forEach((photo, index) => {
        const photoUrl = asString(photo.url);
        if (!photoUrl) return;
        const cleaned = unescapeUrl(photoUrl);
        if (seen.has(cleaned)) return;
        seen.add(cleaned);
        items.push({
          id: `image-${index}`,
          kind: "image",
          url: cleaned,
          extension: extensionFromUrl(cleaned) ?? "jpg",
          mimeType: mimeFromExtension(extensionFromUrl(cleaned) ?? "jpg"),
          thumbnailUrl: cleaned,
        });
      });
  }

  if (items.length === 0) {
    throw new Error("No photos or videos were found in that post.");
  }

  return {
    platform: "twitter",
    sourceUrl: url,
    title,
    author,
    caption: title,
    coverUrl: items[0]?.thumbnailUrl,
    items,
  };
}

/**
 * FxTwitter mirrors X's public embed data without requiring an account. It is
 * used only when the syndication endpoint refuses the request.
 */
async function extractFromFxTwitter(
  url: string,
  tweetId: string,
): Promise<ExtractResult> {
  const response = await fetchWithTimeout(
    `https://api.fxtwitter.com/status/${tweetId}`,
    {
      headers: {
        "User-Agent": MOBILE_UA,
        Accept: "application/json",
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      `X/Twitter fallback failed with status: ${response.status}`,
    );
  }
  const payload = (await response.json()) as unknown;
  const tweet = asRecord(asRecord(payload)?.tweet);
  if (!tweet) {
    throw new Error("Couldn't read that X/Twitter post.");
  }

  const authorRecord = asRecord(tweet.author);
  const author =
    asString(authorRecord?.screen_name) ?? asString(authorRecord?.name);
  const title = asString(tweet.text);
  const mediaRecord = asRecord(tweet.media);
  let mediaEntries = asArray(mediaRecord?.all);
  if (mediaEntries.length === 0) {
    mediaEntries = [
      ...asArray(mediaRecord?.photos),
      ...asArray(mediaRecord?.videos),
    ];
  }

  const items: MediaItem[] = [];
  const seen = new Set<string>();

  mediaEntries
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry)
    .forEach((media, index) => {
      const type = asString(media.type);
      const thumbnail = asString(media.thumbnail_url);
      if (type === "photo") {
        const photoUrl = asString(media.url);
        if (!photoUrl) return;
        const cleaned = unescapeUrl(photoUrl);
        if (seen.has(cleaned)) return;
        seen.add(cleaned);
        items.push({
          id: `image-${index}`,
          kind: "image",
          url: cleaned,
          extension: extensionFromUrl(cleaned) ?? "jpg",
          mimeType: mimeFromExtension(extensionFromUrl(cleaned) ?? "jpg"),
          thumbnailUrl: cleaned,
          width: asNumber(media.width),
          height: asNumber(media.height),
        });
        return;
      }

      const formats = asArray(media.formats)
        .map((entry) => asRecord(entry))
        .filter((entry): entry is JsonRecord => !!entry)
        .filter((entry) => {
          const formatUrl = asString(entry.url) ?? "";
          const container = asString(entry.container) ?? "";
          return (
            formatUrl.length > 0 &&
            (container === "mp4" ||
              (container === "" && formatUrl.includes(".mp4")))
          );
        })
        .sort(
          (a, b) => (asNumber(b.bitrate) ?? 0) - (asNumber(a.bitrate) ?? 0),
        );
      const fallbackUrl = asString(media.url);
      const videoUrls = uniqueUrls([
        ...formats.map((entry) => asString(entry.url)),
        fallbackUrl?.includes(".mp4") ? fallbackUrl : undefined,
      ]);
      const cleaned = videoUrls[0];
      if (!cleaned || seen.has(cleaned)) return;
      seen.add(cleaned);
      const fallbackUrls = videoUrls.slice(1);
      items.push({
        id: `video-${index}`,
        kind: "video",
        url: cleaned,
        extension: "mp4",
        mimeType: "video/mp4",
        thumbnailUrl: thumbnail ? unescapeUrl(thumbnail) : undefined,
        width: asNumber(media.width),
        height: asNumber(media.height),
        duration: asNumber(media.duration),
        hasAudio: type !== "gif",
        ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      });
    });

  if (items.length === 0) {
    throw new Error("No photos or videos were found in that post.");
  }

  return {
    platform: "twitter",
    sourceUrl: url,
    title,
    author,
    caption: title,
    coverUrl: items[0]?.thumbnailUrl,
    items,
  };
}

export async function extractTwitter(url: string): Promise<ExtractResult> {
  const tweetId = extractTweetId(url);
  if (!tweetId) {
    throw new Error("Could not determine the tweet ID from that URL.");
  }

  // Query both sources at once: the official syndication endpoint can be
  // slow or blocked on some networks, while FxTwitter mirrors the same embed
  // data. Whichever answers first wins, so the user doesn't wait for a timeout.
  return await new Promise<ExtractResult>((resolve, reject) => {
    const errors: unknown[] = [];
    let settled = false;

    const onSuccess = (result: ExtractResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const onFailure = (error: unknown) => {
      errors.push(error);
      if (settled || errors.length < 2) return;
      settled = true;
      const first = errors[0];
      reject(
        first instanceof Error
          ? first
          : error instanceof Error
            ? error
            : new Error("Couldn't read that X/Twitter post."),
      );
    };

    void extractFromSyndication(url, tweetId).then(onSuccess, onFailure);
    void extractFromFxTwitter(url, tweetId).then(onSuccess, onFailure);
  });
}
