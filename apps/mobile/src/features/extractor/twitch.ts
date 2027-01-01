import {
  parseHlsMasterPlaylist,
  selectHlsVariant,
} from "@/features/extractor/hls";
import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
} from "@/features/extractor/types";
import { fetchWithTimeout, unescapeUrl } from "@/features/extractor/utils";
import { DESKTOP_UA } from "@/lib/constants";

// Public web client ID used by Twitch's own web player for unauthenticated
// clip and VOD metadata queries.
const TWITCH_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";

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

export function extractTwitchClipSlug(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "clips.twitch.tv") {
      const slug = parsed.pathname.split("/").filter(Boolean)[0];
      return slug && /^[A-Za-z0-9_-]+$/.test(slug) ? slug : null;
    }
    if (host === "twitch.tv" || host.endsWith(".twitch.tv")) {
      const match = parsed.pathname.match(/\/clip\/([A-Za-z0-9_-]+)/);
      return match?.[1] ?? null;
    }
  } catch {
    // Ignore malformed URLs.
  }
  return null;
}

export function extractTwitchVodId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host.includes("twitch.tv")) return null;
    if (host === "player.twitch.tv") {
      const video = parsed.searchParams.get("video");
      return video && /^\d+$/.test(video) ? video : null;
    }
    const match =
      parsed.pathname.match(/\/videos\/(\d+)/) ??
      parsed.pathname.match(/\/v\/(\d+)/);
    return match?.[1] ?? null;
  } catch {
    // Ignore malformed URLs.
  }
  return null;
}

async function fetchTwitchGql(
  query: string,
  variables: Record<string, unknown>,
  label: string,
): Promise<JsonRecord> {
  let response: Response;
  try {
    response = await fetchWithTimeout(
      "https://gql.twitch.tv/gql",
      {
        method: "POST",
        headers: {
          "Client-ID": TWITCH_CLIENT_ID,
          "Content-Type": "application/json",
          "User-Agent": DESKTOP_UA,
        },
        body: JSON.stringify({ query, variables }),
      },
      20_000,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        `The Twitch ${label} request timed out. Check your connection and retry.`,
      );
    }
    throw new Error("Couldn't reach Twitch. Check your connection and retry.");
  }
  if (!response.ok) {
    throw new Error(
      `Twitch ${label} fetch failed with status: ${response.status}`,
    );
  }
  try {
    const payload = asRecord(await response.json());
    if (!payload) {
      throw new Error("empty");
    }
    return payload;
  } catch {
    throw new Error("Twitch returned an unexpected response.");
  }
}

const CLIP_QUERY = `query Clip($slug: ID!) {
  clip(slug: $slug) {
    title
    thumbnailURL
    durationSeconds
    broadcaster {
      displayName
      login
    }
    playbackAccessToken(params: {
      platform: "web"
      playerBackend: "mediaplayer"
      playerType: "site"
    }) {
      value
      signature
    }
    videoQualities {
      frameRate
      quality
      sourceURL
    }
  }
}`;

const VOD_QUERY = `query Video($id: ID!) {
  video(id: $id) {
    title
    lengthSeconds
    createdAt
    previewThumbnailURL(width: 640)
    owner {
      displayName
      login
    }
    playbackAccessToken(params: {
      platform: "web"
      playerBackend: "mediaplayer"
      playerType: "site"
    }) {
      value
      signature
    }
  }
}`;

async function extractTwitchClip(
  url: string,
  slug: string,
): Promise<ExtractResult> {
  const payload = await fetchTwitchGql(CLIP_QUERY, { slug }, "clip");
  const clip = asRecord(asRecord(asRecord(payload)?.data)?.clip);
  if (!clip) {
    throw new Error(
      "That Twitch clip is unavailable, private, or may have expired.",
    );
  }

  const qualities = asArray(clip.videoQualities)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry)
    .map((entry) => ({
      quality: Number.parseFloat(asString(entry.quality) ?? "0") || 0,
      url: asString(entry.sourceURL),
    }))
    .filter((entry): entry is { quality: number; url: string } => !!entry.url)
    .sort((a, b) => b.quality - a.quality);

  const selected = qualities[0];
  if (!selected) {
    throw new Error("No downloadable video was found for that Twitch clip.");
  }

  const token = asRecord(clip.playbackAccessToken);
  const tokenValue = asString(token?.value);
  const tokenSignature = asString(token?.signature);
  if (!tokenValue || !tokenSignature) {
    throw new Error("Couldn't authorize playback for that Twitch clip.");
  }
  const signedUrls = [
    ...new Set(
      qualities.map((entry) => {
        const signed = `${entry.url}${entry.url.includes("?") ? "&" : "?"}sig=${encodeURIComponent(tokenSignature)}&token=${encodeURIComponent(tokenValue)}`;
        return unescapeUrl(signed);
      }),
    ),
  ];
  const signedUrl = signedUrls[0];
  const fallbackUrls = signedUrls.slice(1);

  const title = asString(clip.title);
  const broadcaster = asRecord(clip.broadcaster);
  const author =
    asString(broadcaster?.displayName) ?? asString(broadcaster?.login);
  const thumbnailUrl = asString(clip.thumbnailURL);
  const duration = asNumber(clip.durationSeconds);

  const item: MediaItem = {
    id: "video-0",
    kind: "video",
    url: signedUrl,
    extension: "mp4",
    mimeType: "video/mp4",
    thumbnailUrl: thumbnailUrl ? unescapeUrl(thumbnailUrl) : undefined,
    title,
    duration,
    hasAudio: true,
    ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
  };

  return {
    platform: "twitch",
    sourceUrl: url,
    title,
    author,
    caption: title,
    coverUrl: item.thumbnailUrl,
    items: [item],
  };
}

async function extractTwitchVod(
  url: string,
  vodId: string,
  options: ExtractOptions,
): Promise<ExtractResult> {
  const payload = await fetchTwitchGql(VOD_QUERY, { id: vodId }, "VOD");
  const video = asRecord(asRecord(asRecord(payload)?.data)?.video);
  if (!video) {
    throw new Error(
      "That Twitch VOD is unavailable, subscriber-only, or may have expired.",
    );
  }

  const token = asRecord(video.playbackAccessToken);
  const tokenValue = asString(token?.value);
  const tokenSignature = asString(token?.signature);
  if (!tokenValue || !tokenSignature) {
    throw new Error("Couldn't authorize playback for that Twitch VOD.");
  }

  const usherUrl = `https://usher.ttvnw.net/vod/${vodId}.m3u8?allow_source=true&allow_audio_only=true&sig=${encodeURIComponent(tokenSignature)}&token=${encodeURIComponent(tokenValue)}`;
  let usherResponse: Response;
  try {
    usherResponse = await fetchWithTimeout(
      usherUrl,
      {
        headers: {
          "User-Agent": DESKTOP_UA,
          Accept: "application/vnd.apple.mpegurl,application/x-mpegURL,*/*",
          Referer: "https://www.twitch.tv/",
        },
      },
      20_000,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        "The Twitch VOD playlist request timed out. Check your connection and retry.",
      );
    }
    throw new Error("Couldn't reach Twitch. Check your connection and retry.");
  }
  if (!usherResponse.ok) {
    throw new Error(
      `Twitch VOD playlist fetch failed with status: ${usherResponse.status}`,
    );
  }
  const playlistText = await usherResponse.text();
  if (!playlistText.includes("#EXTM3U")) {
    throw new Error("Twitch didn't return a playable VOD playlist.");
  }
  const master = parseHlsMasterPlaylist(playlistText, usherUrl);
  if (master.variants.length === 0) {
    throw new Error("No downloadable video was found for that Twitch VOD.");
  }

  const title = asString(video.title);
  const owner = asRecord(video.owner);
  const author = asString(owner?.displayName) ?? asString(owner?.login);
  const rawThumbnail = asString(video.previewThumbnailURL);
  const thumbnailUrl = rawThumbnail
    ? unescapeUrl(rawThumbnail.replace("{height}", "360"))
    : undefined;
  const duration = asNumber(video.lengthSeconds);

  const audioVariant = master.variants
    .filter(
      (variant) =>
        (variant.height ?? 0) === 0 ||
        variant.videoGroup?.toLowerCase() === "audio_only",
    )
    .sort((a, b) => b.bandwidth - a.bandwidth)[0];

  const variant = selectHlsVariant(master.variants, options.videoQuality);
  if (!variant) {
    throw new Error("No downloadable video was found for that Twitch VOD.");
  }
  const items: MediaItem[] = [
    {
      id: "video-0",
      kind: "video",
      url: variant.url,
      extension: "mp4",
      mimeType: "video/mp4",
      width: variant.width,
      height: variant.height,
      thumbnailUrl,
      title,
      duration,
      hasAudio: true,
      hls: true,
    },
  ];
  if (audioVariant) {
    items.push({
      id: "audio-0",
      kind: "audio",
      url: audioVariant.url,
      extension: "m4a",
      mimeType: "audio/mp4",
      thumbnailUrl,
      title,
      duration,
      hasAudio: true,
      extraAudio: false,
      hls: true,
    });
  }

  return {
    platform: "twitch",
    sourceUrl: url,
    title,
    author,
    caption: title,
    coverUrl: thumbnailUrl,
    items,
  };
}

export async function extractTwitch(
  url: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const slug = extractTwitchClipSlug(url);
  if (slug) return extractTwitchClip(url, slug);
  const vodId = extractTwitchVodId(url);
  if (vodId) return extractTwitchVod(url, vodId, options);
  throw new Error(
    "Twitch live streams need the media resolver. Clips and VODs can be downloaded on-device.",
  );
}
