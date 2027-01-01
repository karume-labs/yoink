import {
  type HlsMasterPlaylist,
  parseHlsMasterPlaylist,
  selectHlsAudioRendition,
  selectHlsVariant,
} from "@/features/extractor/hls";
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

interface VimeoUrlInfo {
  id: string;
  hash?: string;
}

export function extractVimeoId(url: string): VimeoUrlInfo | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!host.includes("vimeo.com")) return null;
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (host === "player.vimeo.com") {
      const videoIndex = parts.indexOf("video");
      const id = videoIndex >= 0 ? parts[videoIndex + 1] : parts[0];
      if (!id || !/^\d+$/.test(id)) return null;
      return { id, hash: parsed.searchParams.get("h") ?? undefined };
    }
    const path = parsed.pathname;
    const direct = path.match(/^\/(\d+)(?:\/([A-Za-z0-9]+))?/);
    if (direct?.[1]) {
      const candidateHash = direct[2];
      return {
        id: direct[1],
        hash:
          parsed.searchParams.get("h") ??
          (candidateHash && /^[A-Za-z0-9]{6,}$/.test(candidateHash)
            ? candidateHash
            : undefined),
      };
    }
    const nested = path.match(/\/(?:video|videos|v)\/(\d+)/);
    if (nested?.[1]) {
      return {
        id: nested[1],
        hash: parsed.searchParams.get("h") ?? undefined,
      };
    }
    const trailing = parts[parts.length - 1];
    if (trailing && /^\d+$/.test(trailing)) {
      return {
        id: trailing,
        hash: parsed.searchParams.get("h") ?? undefined,
      };
    }
  } catch {
    // Ignore malformed URLs.
  }
  return null;
}

function parsePlayerConfig(html: string): JsonRecord | null {
  const marker = html.match(/window\.playerConfig\s*=\s*/);
  if (!marker) return null;
  const start = html.indexOf("{", (marker.index ?? 0) + marker[0].length);
  if (start === -1) return null;
  const slice = sliceBalancedJson(html, start);
  if (!slice) return null;
  try {
    return asRecord(JSON.parse(slice));
  } catch {
    return null;
  }
}

async function fetchVimeoConfig(
  id: string,
  hash?: string,
): Promise<JsonRecord> {
  const headers: Record<string, string> = {
    "User-Agent": DESKTOP_UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: "https://vimeo.com/",
  };
  const query = hash ? `?h=${encodeURIComponent(hash)}` : "";
  let lastError: unknown;

  try {
    const response = await fetchWithTimeout(
      `https://player.vimeo.com/video/${id}${query}`,
      { headers },
      20_000,
    );
    if (response.ok) {
      const html = await response.text();
      const config = parsePlayerConfig(html);
      if (config) return config;
    } else {
      lastError = new Error(`Vimeo returned status ${response.status}.`);
    }
  } catch (error) {
    lastError =
      error instanceof Error && error.name === "AbortError"
        ? new Error(
            "The Vimeo request timed out. Check your connection and retry.",
          )
        : new Error("Couldn't reach Vimeo. Check your connection and retry.");
  }

  try {
    const response = await fetchWithTimeout(
      `https://player.vimeo.com/video/${id}/config${query}`,
      {
        headers: {
          ...headers,
          Accept: "application/json",
        },
      },
      20_000,
    );
    if (response.ok) {
      const config = asRecord(await response.json());
      if (config) return config;
    } else {
      lastError = new Error(`Vimeo returned status ${response.status}.`);
    }
  } catch (error) {
    lastError =
      error instanceof Error && error.name === "AbortError"
        ? new Error(
            "The Vimeo request timed out. Check your connection and retry.",
          )
        : new Error("Couldn't reach Vimeo. Check your connection and retry.");
  }

  if (lastError instanceof Error) throw lastError;
  throw new Error(
    "Couldn't read Vimeo's player data for that video. It may be private or embed-restricted.",
  );
}

function collectHlsMasterUrls(hls: JsonRecord | null): string[] {
  if (!hls) return [];
  const cdns = asRecord(hls.cdns);
  if (!cdns) return [];
  const ordered: JsonRecord[] = [];
  const defaultCdn = asString(hls.default_cdn);
  if (defaultCdn) {
    const preferred = asRecord(cdns[defaultCdn]);
    if (preferred) ordered.push(preferred);
  }
  for (const value of Object.values(cdns)) {
    const record = asRecord(value);
    if (record && !ordered.includes(record)) ordered.push(record);
  }
  const urls: string[] = [];
  for (const cdn of ordered) {
    for (const key of ["url", "avc_url", "fallback_url"]) {
      const candidate = asString(cdn[key]);
      if (candidate && !urls.includes(candidate)) urls.push(candidate);
    }
  }
  return urls;
}

async function fetchHlsMaster(urls: string[]): Promise<HlsMasterPlaylist> {
  const headers: Record<string, string> = {
    "User-Agent": DESKTOP_UA,
    Accept: "application/vnd.apple.mpegurl,application/x-mpegURL,*/*",
    Referer: "https://vimeo.com/",
  };
  let lastError: unknown;
  for (const url of urls) {
    try {
      const response = await fetchWithTimeout(url, { headers }, 20_000);
      if (!response.ok) {
        lastError = new Error(
          `Vimeo's video playlist returned status ${response.status}.`,
        );
        continue;
      }
      const text = await response.text();
      if (!text.includes("#EXTM3U")) continue;
      const parsed = parseHlsMasterPlaylist(text, url);
      if (parsed.variants.length > 0) return parsed;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError instanceof Error && lastError.name === "AbortError") {
    throw new Error(
      "The Vimeo playlist request timed out. Check your connection and retry.",
    );
  }
  throw new Error(
    lastError instanceof Error
      ? lastError.message
      : "Couldn't read Vimeo's video playlist.",
  );
}

interface VimeoProgressive {
  url: string;
  width?: number;
  height?: number;
  mimeType?: string;
}

export async function extractVimeo(
  url: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const info = extractVimeoId(url);
  if (!info) {
    throw new Error("Could not determine the Vimeo video ID from that URL.");
  }

  const config = await fetchVimeoConfig(info.id, info.hash);
  const video = asRecord(config.video);
  const request = asRecord(config.request);
  const files = asRecord(request?.files);
  const drm = request?.drm;

  const title = asString(video?.title);
  const duration = asNumber(video?.duration);
  const thumbnailUrl = asString(video?.thumbnail_url);
  const owner = asRecord(video?.owner);
  const author = asString(owner?.name) ?? asString(owner?.url);
  const videoWidth = asNumber(video?.width);
  const videoHeight = asNumber(video?.height);

  const progressive: VimeoProgressive[] = asArray(files?.progressive)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry)
    .map((entry) => ({
      url: asString(entry.url) ?? "",
      width: asNumber(entry.width),
      height: asNumber(entry.height),
      mimeType: asString(entry.mime),
    }))
    .filter((entry) => entry.url.length > 0);

  const hls = asRecord(files?.hls);
  let master: HlsMasterPlaylist | null = null;
  if (hls && !drm) {
    const masterUrls = collectHlsMasterUrls(hls);
    if (masterUrls.length > 0) {
      try {
        master = await fetchHlsMaster(masterUrls);
      } catch (error) {
        if (progressive.length === 0) throw error;
      }
    }
  }

  if (master) {
    const variant = selectHlsVariant(master.variants, options.videoQuality);
    if (!variant) {
      throw new Error("Vimeo didn't expose a downloadable video stream.");
    }
    const audio = selectHlsAudioRendition(master.audio, variant.audioGroup);
    const width = variant.width ?? videoWidth;
    const height = variant.height ?? videoHeight;
    const hasMuxedAudio = variant.codecs.some((codec) =>
      codec.startsWith("mp4a"),
    );

    const videoItem: MediaItem = {
      id: "video-0",
      kind: "video",
      url: variant.url,
      extension: "mp4",
      mimeType: "video/mp4",
      width,
      height,
      thumbnailUrl,
      title,
      duration,
      hasAudio: Boolean(audio) || hasMuxedAudio,
      hls: true,
      ...(audio
        ? {
            audioUrl: audio.url,
            audioHls: true,
            audioExtension: "m4a",
          }
        : {}),
    };
    const items: MediaItem[] = [videoItem];

    if (audio) {
      items.push({
        id: "audio-0",
        kind: "audio",
        url: audio.url,
        extension: "m4a",
        mimeType: "audio/mp4",
        thumbnailUrl,
        title,
        duration,
        extraAudio: false,
        hasAudio: true,
        hls: true,
      });
    }

    return {
      platform: "vimeo",
      sourceUrl: url,
      title,
      author,
      caption: title,
      coverUrl: thumbnailUrl,
      items,
    };
  }

  if (progressive.length > 0) {
    const target =
      options.videoQuality && options.videoQuality !== "best"
        ? Number.parseInt(options.videoQuality.replace("p", ""), 10)
        : 1080;
    const sorted = [...progressive].sort((a, b) => {
      const aHeight = a.height ?? 0;
      const bHeight = b.height ?? 0;
      const eligibleA = aHeight > 0 && aHeight <= target;
      const eligibleB = bHeight > 0 && bHeight <= target;
      if (eligibleA !== eligibleB) return eligibleA ? -1 : 1;
      if (eligibleA && eligibleB) return bHeight - aHeight;
      return aHeight - bHeight;
    });
    const selected = sorted[0];
    if (selected) {
      const extension = extensionFromUrl(selected.url) ?? "mp4";
      const item: MediaItem = {
        id: "video-0",
        kind: "video",
        url: unescapeUrl(selected.url),
        extension,
        mimeType: selected.mimeType ?? mimeFromExtension(extension),
        width: selected.width,
        height: selected.height,
        thumbnailUrl,
        title,
        duration,
        hasAudio: true,
      };
      return {
        platform: "vimeo",
        sourceUrl: url,
        title,
        author,
        caption: title,
        coverUrl: thumbnailUrl,
        items: [item],
      };
    }
  }

  if (drm) {
    throw new Error(
      "This Vimeo video is DRM-protected and can't be downloaded on-device.",
    );
  }
  throw new Error("Vimeo didn't expose a downloadable stream for this video.");
}
