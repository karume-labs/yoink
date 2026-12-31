import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
} from "@/features/extractor/types";
import { sliceBalancedJson } from "@/features/extractor/utils";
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

export function extractYouTubeId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "youtu.be") {
      const id = parsed.pathname.split("/").filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : null;
    }
    const v = parsed.searchParams.get("v");
    if (v) return v;
    const match = parsed.pathname.match(
      /(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/,
    );
    return match?.[1] ?? null;
  } catch {
    const match = url.match(
      /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{6,})/,
    );
    return match?.[1] ?? null;
  }
}

function targetHeight(options: ExtractOptions): number {
  switch (options.videoQuality) {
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

interface ParsedPlayer {
  title?: string;
  author?: string;
  duration?: number;
  coverUrl?: string;
  formats: JsonRecord[];
  adaptiveFormats: JsonRecord[];
}

function parsePlayerResponse(payload: unknown): ParsedPlayer | null {
  const root = asRecord(payload);
  if (!root) return null;
  const playability = asRecord(root.playabilityStatus);
  const status = asString(playability?.status);
  if (
    status &&
    status !== "OK" &&
    status !== "LIVE_STREAM_OFFLINE" &&
    status !== "CONTENT_CHECK_REQUIRED"
  ) {
    const reason = asString(playability?.reason);
    throw new Error(
      reason
        ? `YouTube refused this video: ${reason}`
        : "YouTube refused this video. It may be private, age-restricted, or region-locked.",
    );
  }

  const details = asRecord(root.videoDetails);
  const streaming = asRecord(root.streamingData);
  if (!streaming) return null;

  const thumbnails = asArray(asRecord(details?.thumbnail)?.thumbnails)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => !!entry);
  const bestThumb = thumbnails[thumbnails.length - 1];

  return {
    title: asString(details?.title),
    author: asString(details?.author),
    duration: asNumber(details?.lengthSeconds),
    coverUrl: asString(bestThumb?.url),
    formats: asArray(streaming.formats)
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => !!entry),
    adaptiveFormats: asArray(streaming.adaptiveFormats)
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => !!entry),
  };
}

interface InnertubeClient {
  name: string;
  version: string;
  clientNameHeader: string;
  userAgent: string;
  clientContext: Record<string, unknown>;
}

// YouTube rotates valid InnerTube clients/versions regularly. Try a couple
// of current ones before falling back to scraping the watch page.
const INNERTUBE_CLIENTS: InnertubeClient[] = [
  {
    name: "ANDROID",
    version: "20.10.38",
    clientNameHeader: "3",
    userAgent:
      "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
    clientContext: {
      clientName: "ANDROID",
      clientVersion: "20.10.38",
      androidSdkVersion: 34,
      hl: "en",
      gl: "US",
    },
  },
  {
    name: "IOS",
    version: "20.10.4",
    clientNameHeader: "5",
    userAgent:
      "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_0 like Mac OS X;)",
    clientContext: {
      clientName: "IOS",
      clientVersion: "20.10.4",
      deviceModel: "iPhone16,2",
      osName: "iPhone",
      osVersion: "18.0.0.0",
      hl: "en",
      gl: "US",
    },
  },
  {
    name: "ANDROID_VR",
    version: "1.60.19",
    clientNameHeader: "28",
    userAgent:
      "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3 Build/SQ3A.220605.009.A1) gzip",
    clientContext: {
      clientName: "ANDROID_VR",
      clientVersion: "1.60.19",
      deviceMake: "Oculus",
      deviceModel: "Quest 3",
      androidSdkVersion: 32,
      osName: "Android",
      osVersion: "12",
      hl: "en",
      gl: "US",
    },
  },
];

async function fetchInnertubeWithClient(
  videoId: string,
  client: InnertubeClient,
): Promise<ParsedPlayer | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(
      "https://www.youtube.com/youtubei/v1/player?key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": client.userAgent,
          "X-YouTube-Client-Name": client.clientNameHeader,
          "X-YouTube-Client-Version": client.version,
          Accept: "application/json",
        },
        body: JSON.stringify({
          context: { client: client.clientContext },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) return null;
    const payload = (await response.json()) as unknown;
    const parsed = parsePlayerResponse(payload);
    if (
      !parsed ||
      (parsed.formats.length === 0 && parsed.adaptiveFormats.length === 0)
    ) {
      return null;
    }
    return parsed;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchInnertube(videoId: string): Promise<ParsedPlayer | null> {
  let lastError: Error | null = null;
  for (const client of INNERTUBE_CLIENTS) {
    try {
      const parsed = await fetchInnertubeWithClient(videoId, client);
      if (parsed) return parsed;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  if (lastError) throw lastError;
  return null;
}

async function fetchWatchPage(videoId: string): Promise<ParsedPlayer | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&bpctr=9999999999&has_verified=1`,
      {
        headers: {
          "User-Agent": MOBILE_UA,
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: controller.signal,
      },
    );
    if (!response.ok) return null;
    const html = await response.text();
    const marker = html.match(/ytInitialPlayerResponse\s*=\s*/);
    if (!marker) return null;
    const start = html.indexOf("{", marker.index);
    if (start === -1) return null;
    const slice = sliceBalancedJson(html, start);
    if (!slice) return null;
    try {
      return parsePlayerResponse(JSON.parse(slice) as unknown);
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function heightOf(format: JsonRecord): number {
  return asNumber(format.height) ?? 0;
}

function widthOf(format: JsonRecord): number {
  return asNumber(format.width) ?? 0;
}

function hasUrl(format: JsonRecord): boolean {
  return typeof format.url === "string" && format.url.length > 0;
}

function uniqueUrls(urls: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const url of urls) {
    if (!url || seen.has(url)) continue;
    seen.add(url);
    result.push(url);
  }
  return result;
}

export async function extractYouTube(
  url: string,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const videoId = extractYouTubeId(url);
  if (!videoId) {
    throw new Error("Could not determine the YouTube video ID from that URL.");
  }

  let player: ParsedPlayer | null = null;
  let lastError: Error | null = null;
  try {
    player = await fetchInnertube(videoId);
  } catch (error) {
    lastError = error instanceof Error ? error : new Error(String(error));
  }
  if (!player) {
    try {
      player = await fetchWatchPage(videoId);
    } catch (error) {
      lastError =
        lastError ??
        (error instanceof Error ? error : new Error(String(error)));
    }
  }
  if (!player) {
    if (lastError) throw lastError;
    throw new Error("Couldn't read YouTube's video data.");
  }

  const items: MediaItem[] = [];
  const target = targetHeight(options);
  const byHeightAscending = (a: JsonRecord, b: JsonRecord) =>
    heightOf(a) - heightOf(b);

  const progressive = player.formats
    .filter(hasUrl)
    .filter((format) => heightOf(format) > 0)
    .sort((a, b) => heightOf(b) - heightOf(a));
  const eligibleProgressive = progressive.filter(
    (format) => heightOf(format) <= target,
  );
  const progressivePool =
    eligibleProgressive.length > 0
      ? eligibleProgressive
      : [...progressive].sort(byHeightAscending);

  // Adaptive streams are video-only; pair the chosen MP4 video with the best
  // m4a audio track and mux them on-device when downloading.
  const adaptiveVideo = player.adaptiveFormats
    .filter(hasUrl)
    .filter((format) => {
      const mime = asString(format.mimeType) ?? "";
      return mime.startsWith("video/mp4") && heightOf(format) > 0;
    });
  const h264Video = adaptiveVideo.filter((format) =>
    (asString(format.mimeType) ?? "").includes("avc1"),
  );
  const videoPool = h264Video.length > 0 ? h264Video : adaptiveVideo;
  const eligibleAdaptive = videoPool
    .filter((format) => heightOf(format) <= target)
    .sort((a, b) => heightOf(b) - heightOf(a));
  const adaptivePool =
    eligibleAdaptive.length > 0
      ? eligibleAdaptive
      : [...videoPool].sort(byHeightAscending);

  const audioFormats = player.adaptiveFormats
    .filter(hasUrl)
    .filter((format) => {
      const mime = asString(format.mimeType) ?? "";
      return mime.startsWith("audio/");
    });
  const m4aAudio = audioFormats
    .filter((format) => (asString(format.mimeType) ?? "").includes("audio/mp4"))
    .sort((a, b) => (asNumber(b.bitrate) ?? 0) - (asNumber(a.bitrate) ?? 0));
  const chosenAudio = m4aAudio[0] ?? null;
  const audioUrls = uniqueUrls(m4aAudio.map((format) => asString(format.url)));
  const audioUrl = audioUrls[0];
  const audioFallbackUrls = audioUrls.slice(1);

  const chosenProgressive = progressivePool[0];
  const chosenAdaptive = adaptivePool[0];
  // Adaptive bitrates go above the old progressive cap, but for qualities a
  // muxed progressive stream already covers, avoiding a mux is faster.
  const preferProgressive =
    !!chosenProgressive &&
    (!chosenAdaptive ||
      !audioUrl ||
      heightOf(chosenProgressive) >= heightOf(chosenAdaptive));
  const useAdaptive = !preferProgressive && !!chosenAdaptive;
  const chosenVideo = useAdaptive
    ? chosenAdaptive
    : (chosenProgressive ?? chosenAdaptive);
  const chosenPool = useAdaptive ? adaptivePool : progressivePool;
  const videoUrls = uniqueUrls(
    chosenVideo
      ? [
          asString(chosenVideo.url),
          ...chosenPool.map((format) => asString(format.url)),
        ]
      : [],
  );

  if (chosenVideo && videoUrls[0]) {
    const selectedHeight = heightOf(chosenVideo);
    const needsMux = useAdaptive && !!audioUrl;
    const fallbackUrls = videoUrls.slice(1);
    items.push({
      id: "video-0",
      kind: "video",
      url: videoUrls[0],
      extension: "mp4",
      mimeType: "video/mp4",
      width: widthOf(chosenVideo) || undefined,
      height: selectedHeight || undefined,
      thumbnailUrl: player.coverUrl,
      title: player.title,
      duration: player.duration,
      hasAudio: useAdaptive ? Boolean(audioUrl) : true,
      ...(fallbackUrls.length > 0 ? { fallbackUrls } : {}),
      ...(needsMux
        ? {
            audioUrl,
            audioExtension: "m4a",
            ...(audioFallbackUrls.length > 0 ? { audioFallbackUrls } : {}),
          }
        : {}),
    });
  }

  if (chosenAudio && audioUrl) {
    const mime = asString(chosenAudio.mimeType) ?? "audio/mp4";
    items.push({
      id: "audio-0",
      kind: "audio",
      url: audioUrl,
      extension: "m4a",
      mimeType: mime.includes("audio/mp4") ? "audio/mp4" : mime,
      thumbnailUrl: player.coverUrl,
      title: player.title,
      duration: player.duration,
      extraAudio: false,
      ...(audioFallbackUrls.length > 0
        ? { fallbackUrls: audioFallbackUrls }
        : {}),
    });
  }

  if (items.length === 0) {
    throw new Error(
      "YouTube didn't expose a downloadable stream for this video.",
    );
  }

  return {
    platform: "youtube",
    sourceUrl: url,
    title: player.title,
    author: player.author,
    caption: player.title,
    coverUrl: player.coverUrl,
    items,
  };
}
