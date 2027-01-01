import { isHlsUrl } from "@/features/extractor/hls";
import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
} from "@/features/extractor/types";
import {
  extensionFromUrl,
  fetchWithTimeout,
  mimeFromExtension,
  sliceBalancedJson,
  unescapeUrl,
} from "@/features/extractor/utils";
import { DESKTOP_UA } from "@/lib/constants";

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

interface SoundCloudHydration {
  entries: JsonRecord[];
}

function parseHydration(html: string): SoundCloudHydration | null {
  const marker = html.match(/window\.__sc_hydration\s*=\s*/);
  if (!marker) return null;
  const start = html.indexOf("[", (marker.index ?? 0) + marker[0].length);
  if (start === -1) return null;
  const raw = sliceBalancedJson(html, start);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const entries = asArray(parsed)
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => !!entry);
    return { entries };
  } catch {
    return null;
  }
}

function hydrationData(entries: JsonRecord[], name: string): JsonRecord | null {
  for (const entry of entries) {
    if (asString(entry.hydratable) === name) {
      return asRecord(entry.data);
    }
  }
  return null;
}

interface ScTranscoding {
  url: string;
  preset: string;
  protocol: string;
  mimeType: string;
}

function collectTranscodings(node: JsonRecord): ScTranscoding[] {
  const media = asRecord(node.media);
  return asArray(media?.transcodings)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry)
    .map((entry) => {
      const format = asRecord(entry.format);
      return {
        url: asString(entry.url) ?? "",
        preset: (asString(entry.preset) ?? "").toLowerCase(),
        protocol: (asString(format?.protocol) ?? "").toLowerCase(),
        mimeType: (asString(format?.mime_type) ?? "").toLowerCase(),
      };
    })
    .filter((entry) => entry.url.length > 0);
}

function transcodingScore(
  transcoding: ScTranscoding,
  options: ExtractOptions,
): number {
  const isHls =
    transcoding.protocol === "hls" ||
    transcoding.mimeType.includes("mpegurl") ||
    isHlsUrl(transcoding.url);
  const isProgressive = transcoding.protocol === "progressive";
  const isMp3 =
    !isHls &&
    (transcoding.mimeType.includes("mpeg") ||
      transcoding.preset.startsWith("mp3") ||
      transcoding.preset.includes("mp3"));
  const isOpus =
    transcoding.mimeType.includes("opus") ||
    transcoding.mimeType.includes("ogg") ||
    transcoding.preset.startsWith("opus");
  const isAac =
    transcoding.mimeType.includes("aac") ||
    transcoding.mimeType.includes("mp4") ||
    transcoding.preset.includes("aac");
  let score = 0;

  if (options.audioFormat === "opus" && isOpus) score += 500;
  if (options.audioFormat === "mp3" && isMp3) score += 500;
  if (options.audioFormat === "m4a" && isAac) score += 500;

  if (isProgressive) score += 700;
  else if (isHls) score += 500;

  if (isMp3) score += 200;
  if (
    transcoding.preset.includes("aac_160") ||
    transcoding.preset.includes("mp3_128")
  )
    score += 120;
  if (transcoding.preset.includes("aac_96")) score += 80;
  if (transcoding.preset.includes("hq") || transcoding.preset.includes("sq"))
    score += 60;

  return score;
}

function selectTranscoding(
  transcodings: ScTranscoding[],
  options: ExtractOptions,
): ScTranscoding | null {
  const sorted = [...transcodings].sort(
    (a, b) => transcodingScore(b, options) - transcodingScore(a, options),
  );
  return sorted[0] ?? null;
}

function streamFormat(
  transcoding: ScTranscoding,
  streamUrl: string,
): {
  hls: boolean;
  extension: string;
  mimeType: string;
} {
  const hls =
    transcoding.protocol === "hls" ||
    transcoding.mimeType.includes("mpegurl") ||
    isHlsUrl(streamUrl);
  if (hls) {
    return { hls: true, extension: "m4a", mimeType: "audio/mp4" };
  }
  const mime = transcoding.mimeType;
  if (mime.includes("opus") || mime.includes("ogg")) {
    return { hls: false, extension: "opus", mimeType: "audio/ogg" };
  }
  if (mime.includes("mpeg") || transcoding.preset.includes("mp3")) {
    return { hls: false, extension: "mp3", mimeType: "audio/mpeg" };
  }
  if (mime.includes("mp4") || mime.includes("aac")) {
    return { hls: false, extension: "m4a", mimeType: "audio/mp4" };
  }
  const extension = extensionFromUrl(streamUrl) ?? "mp3";
  return {
    hls: false,
    extension,
    mimeType: mimeFromExtension(extension) ?? "audio/mpeg",
  };
}

async function resolveStreamUrl(
  transcoding: ScTranscoding,
  clientId: string,
  trackAuthorization?: string,
): Promise<string> {
  let endpoint = transcoding.url;
  try {
    endpoint = new URL(transcoding.url).toString();
  } catch {
    throw new Error("SoundCloud returned an invalid stream address.");
  }
  const separator = endpoint.includes("?") ? "&" : "?";
  endpoint += `${separator}client_id=${encodeURIComponent(clientId)}`;
  if (trackAuthorization) {
    endpoint += `&track_authorization=${encodeURIComponent(trackAuthorization)}`;
  }
  const response = await fetchWithTimeout(
    endpoint,
    {
      headers: {
        "User-Agent": DESKTOP_UA,
        Accept: "application/json",
        Referer: "https://soundcloud.com/",
      },
    },
    20_000,
  );
  if (!response.ok) {
    throw new Error(
      `SoundCloud couldn't authorize that track (status ${response.status}).`,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("SoundCloud returned an unexpected stream response.");
  }
  const streamUrl = asString(asRecord(payload)?.url);
  if (!streamUrl) {
    throw new Error(
      "SoundCloud didn't return a downloadable stream for that track.",
    );
  }
  return unescapeUrl(streamUrl);
}

async function itemFromTrack(
  track: JsonRecord,
  index: number,
  clientId: string,
  options: ExtractOptions,
  fallbackArtwork?: string,
): Promise<MediaItem | null> {
  if (track.streamable === false) return null;
  const state = asString(track.state);
  if (state && state.toLowerCase() !== "finished") return null;

  const transcodings = collectTranscodings(track);
  const transcoding = selectTranscoding(transcodings, options);
  if (!transcoding) return null;

  const authorization = asString(track.track_authorization);
  const streamUrl = await resolveStreamUrl(
    transcoding,
    clientId,
    authorization,
  );
  const format = streamFormat(transcoding, streamUrl);
  const title = asString(track.title);
  const durationMs = asNumber(track.duration) ?? asNumber(track.full_duration);
  const artwork =
    asString(track.artwork_url) ??
    asString(track.user && asRecord(track.user)?.avatar_url) ??
    fallbackArtwork;

  return {
    id: `audio-${index}`,
    kind: "audio",
    url: streamUrl,
    extension: format.extension,
    mimeType: format.mimeType,
    thumbnailUrl: artwork,
    title,
    duration: durationMs !== undefined ? durationMs / 1000 : undefined,
    hasAudio: true,
    extraAudio: false,
    ...(format.hls ? { hls: true } : {}),
  };
}

export async function extractSoundCloud(
  url: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  let response: Response;
  try {
    response = await fetchWithTimeout(
      url,
      {
        headers: {
          "User-Agent": DESKTOP_UA,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      20_000,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        "The SoundCloud request timed out. Check your connection and retry.",
      );
    }
    throw new Error(
      "Couldn't reach SoundCloud. Check your connection and retry.",
    );
  }
  if (!response.ok) {
    throw new Error(
      `SoundCloud page fetch failed with status: ${response.status}`,
    );
  }
  const html = await response.text();
  const hydration = parseHydration(html);
  if (!hydration) {
    throw new Error("Couldn't read SoundCloud's page data for that link.");
  }

  const apiClient = hydrationData(hydration.entries, "apiClient");
  const clientId = asString(apiClient?.id);
  if (!clientId) {
    throw new Error("SoundCloud didn't expose an API client for that page.");
  }

  const playlist = hydrationData(hydration.entries, "playlist");
  if (playlist) {
    const owner = asRecord(playlist.user);
    const author = asString(owner?.full_name) ?? asString(owner?.username);
    const playlistTitle = asString(playlist.title);
    const playlistArtwork = asString(playlist.artwork_url);
    const tracks = asArray(playlist.tracks)
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => !!entry);
    const items: MediaItem[] = [];
    for (const track of tracks.slice(0, 200)) {
      try {
        const item = await itemFromTrack(
          track,
          items.length,
          clientId,
          options,
          playlistArtwork ?? undefined,
        );
        if (item) items.push(item);
      } catch {
        // Skip tracks that can't be streamed and keep the rest of the set.
      }
    }
    if (items.length === 0) {
      throw new Error(
        "No downloadable audio was found in that SoundCloud set.",
      );
    }
    return {
      platform: "soundcloud",
      sourceUrl: url,
      title: playlistTitle,
      author,
      caption: asString(playlist.description),
      coverUrl: items[0]?.thumbnailUrl ?? playlistArtwork ?? undefined,
      items,
    };
  }

  const sound = hydrationData(hydration.entries, "sound");
  if (!sound) {
    throw new Error("No downloadable audio was found on that SoundCloud page.");
  }
  const owner = asRecord(sound.user);
  const author = asString(owner?.full_name) ?? asString(owner?.username);
  const title = asString(sound.title);
  const artwork =
    asString(sound.artwork_url) ?? asString(owner?.avatar_url) ?? undefined;
  const item = await itemFromTrack(sound, 0, clientId, options, artwork);
  if (!item) {
    throw new Error(
      "SoundCloud didn't expose a downloadable stream for that track. It may be private or region-locked.",
    );
  }
  return {
    platform: "soundcloud",
    sourceUrl: url,
    title,
    author,
    caption: asString(sound.description),
    coverUrl: artwork,
    items: [item],
  };
}
