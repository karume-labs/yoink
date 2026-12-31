import type { ExtractResult, MediaItem } from "@/features/extractor/types";
import { unescapeUrl } from "@/features/extractor/utils";
import { DESKTOP_UA } from "@/lib/constants";

// Public web client ID used by Twitch's own web player for unauthenticated
// clip metadata queries.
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

export async function extractTwitch(url: string): Promise<ExtractResult> {
  const slug = extractTwitchClipSlug(url);
  if (!slug) {
    throw new Error(
      "Twitch live streams and VODs need the media resolver. Clips can be downloaded on-device.",
    );
  }

  const query = `query Clip($slug: ID!) {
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch("https://gql.twitch.tv/gql", {
      method: "POST",
      headers: {
        "Client-ID": TWITCH_CLIENT_ID,
        "Content-Type": "application/json",
        "User-Agent": DESKTOP_UA,
      },
      body: JSON.stringify({ query, variables: { slug } }),
      signal: controller.signal,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error && error.name === "AbortError"
        ? "The Twitch clip request timed out. Check your connection and retry."
        : "Couldn't reach Twitch. Check your connection and retry.",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error(`Twitch clip fetch failed with status: ${response.status}`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Twitch returned an unexpected response.");
  }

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
  const duration =
    typeof clip.durationSeconds === "number" ? clip.durationSeconds : undefined;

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
