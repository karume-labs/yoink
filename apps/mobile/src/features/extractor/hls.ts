import type { VideoQuality } from "@/features/preferences/types";

export interface HlsVariant {
  url: string;
  bandwidth: number;
  width?: number;
  height?: number;
  frameRate?: number;
  codecs: string[];
  audioGroup?: string;
  videoGroup?: string;
}

export interface HlsAudioRendition {
  groupId: string;
  url: string;
  name?: string;
  default: boolean;
  autoselect: boolean;
}

export interface HlsMasterPlaylist {
  variants: HlsVariant[];
  audio: HlsAudioRendition[];
}

export interface HlsMediaSegment {
  url: string;
  duration: number;
}

export interface HlsMediaPlaylist {
  init?: string;
  segments: HlsMediaSegment[];
  encrypted: boolean;
}

function parseAttributes(input: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const regex = /([A-Z0-9-]+)=("(?:[^"\\]|\\.)*"|[^,]*)/gi;
  let match = regex.exec(input);
  while (match) {
    const key = match[1]?.toUpperCase();
    let value = match[2] ?? "";
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1).replace(/\\"/g, '"');
    }
    if (key) attributes[key] = value.replace(/&amp;/g, "&");
    match = regex.exec(input);
  }
  return attributes;
}

function resolveUrl(value: string, baseUrl: string): string | null {
  const cleaned = value.trim();
  if (!cleaned) return null;
  try {
    return new URL(cleaned, baseUrl).toString();
  } catch {
    return cleaned.startsWith("http") ? cleaned : null;
  }
}

function parseResolution(
  value: string | undefined,
): { width: number; height: number } | null {
  if (!value) return null;
  const match = value.match(/^(\d+)x(\d+)$/i);
  if (!match) return null;
  const width = Number.parseInt(match[1] ?? "", 10);
  const height = Number.parseInt(match[2] ?? "", 10);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return { width, height };
}

export function parseHlsMasterPlaylist(
  text: string,
  baseUrl: string,
): HlsMasterPlaylist {
  const variants: HlsVariant[] = [];
  const audio: HlsAudioRendition[] = [];
  const lines = text.split(/\r?\n/);
  let pendingStream: Record<string, string> | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#EXT-X-MEDIA:")) {
      const attrs = parseAttributes(line.slice("#EXT-X-MEDIA:".length));
      if ((attrs.TYPE ?? "").toUpperCase() !== "AUDIO") continue;
      const uri = attrs.URI ? resolveUrl(attrs.URI, baseUrl) : null;
      if (!uri) continue;
      audio.push({
        groupId: attrs["GROUP-ID"] ?? "",
        url: uri,
        name: attrs.NAME,
        default: (attrs.DEFAULT ?? "").toUpperCase() === "YES",
        autoselect: (attrs.AUTOSELECT ?? "").toUpperCase() === "YES",
      });
      continue;
    }
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      pendingStream = parseAttributes(line.slice("#EXT-X-STREAM-INF:".length));
      continue;
    }
    if (line.startsWith("#")) continue;
    if (!pendingStream) continue;
    const url = resolveUrl(line, baseUrl);
    const attrs = pendingStream;
    pendingStream = null;
    if (!url) continue;
    const resolution = parseResolution(attrs.RESOLUTION);
    const bandwidth = Number.parseInt(attrs.BANDWIDTH ?? "0", 10) || 0;
    const frameRate = Number.parseFloat(attrs["FRAME-RATE"] ?? "");
    const codecs = (attrs.CODECS ?? "")
      .split(",")
      .map((codec) => codec.trim().toLowerCase())
      .filter(Boolean);
    variants.push({
      url,
      bandwidth,
      width: resolution?.width,
      height: resolution?.height,
      frameRate: Number.isFinite(frameRate) ? frameRate : undefined,
      codecs,
      audioGroup: attrs.AUDIO,
      videoGroup: attrs.VIDEO,
    });
  }

  return { variants, audio };
}

export function parseHlsMediaPlaylist(
  text: string,
  baseUrl: string,
): HlsMediaPlaylist {
  const segments: HlsMediaSegment[] = [];
  let init: string | undefined;
  let encrypted = false;
  let pendingDuration = 0;
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#EXT-X-KEY:")) {
      const attrs = parseAttributes(line.slice("#EXT-X-KEY:".length));
      if ((attrs.METHOD ?? "").toUpperCase() !== "NONE") encrypted = true;
      continue;
    }
    if (line.startsWith("#EXT-X-MAP:")) {
      const attrs = parseAttributes(line.slice("#EXT-X-MAP:".length));
      if (attrs.URI) {
        init = resolveUrl(attrs.URI, baseUrl) ?? undefined;
      }
      continue;
    }
    if (line.startsWith("#EXTINF:")) {
      const duration = Number.parseFloat(line.slice("#EXTINF:".length));
      pendingDuration = Number.isFinite(duration) ? duration : 0;
      continue;
    }
    if (line.startsWith("#")) continue;
    const url = resolveUrl(line, baseUrl);
    if (url) {
      segments.push({ url, duration: pendingDuration });
    }
    pendingDuration = 0;
  }

  return { init, segments, encrypted };
}

export function isHlsUrl(url: string): boolean {
  if (!url) return false;
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".m3u8");
  } catch {
    return /\.m3u8(?:$|[?#])/i.test(url);
  }
}

export function targetHeightForQuality(quality?: VideoQuality): number {
  switch (quality) {
    case "360p":
      return 360;
    case "480p":
      return 480;
    case "720p":
      return 720;
    case "1080p":
      return 1080;
    case "1440p":
      return 1440;
    case "2160p":
      return 2160;
    default:
      return 1080;
  }
}

export function selectHlsVariant(
  variants: HlsVariant[],
  quality?: VideoQuality,
): HlsVariant | null {
  const videoVariants = variants.filter((variant) => (variant.height ?? 0) > 0);
  if (videoVariants.length === 0) return null;
  const avcVariants = videoVariants.filter((variant) =>
    variant.codecs.some((codec) => codec.startsWith("avc1")),
  );
  const pool = avcVariants.length > 0 ? avcVariants : videoVariants;
  const target = targetHeightForQuality(quality);
  const eligible = pool.filter((variant) => (variant.height ?? 0) <= target);
  const sorted = [...(eligible.length > 0 ? eligible : pool)].sort((a, b) => {
    if (eligible.length > 0) {
      const heightDiff = (b.height ?? 0) - (a.height ?? 0);
      if (heightDiff !== 0) return heightDiff;
      return b.bandwidth - a.bandwidth;
    }
    const heightDiff = (a.height ?? 0) - (b.height ?? 0);
    if (heightDiff !== 0) return heightDiff;
    return b.bandwidth - a.bandwidth;
  });
  return sorted[0] ?? null;
}

export function selectHlsAudioRendition(
  audio: HlsAudioRendition[],
  groupId?: string,
): HlsAudioRendition | null {
  if (audio.length === 0) return null;
  const grouped = groupId
    ? audio.filter((entry) => entry.groupId === groupId)
    : [];
  const pool = grouped.length > 0 ? grouped : audio;
  return (
    pool.find((entry) => entry.default) ??
    pool.find((entry) => entry.autoselect) ??
    pool[0] ??
    null
  );
}
