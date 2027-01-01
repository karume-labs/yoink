import { File, FileMode, Paths } from "expo-file-system";
import { requestPermissionsAsync } from "expo-media-library";
import { muxVideoAudio, remuxMedia } from "@/features/downloads/services/muxer";
import {
  type SavedMedia,
  saveToYoinkAlbum,
} from "@/features/downloads/services/yoinkAlbum";
import {
  parseHlsMasterPlaylist,
  parseHlsMediaPlaylist,
  selectHlsVariant,
} from "@/features/extractor/hls";
import type { MediaItem, Platform } from "@/features/extractor/types";
import { fetchWithTimeout } from "@/features/extractor/utils";
import { MOBILE_UA } from "@/lib/constants";

function refererFor(platform: Platform): string {
  switch (platform) {
    case "tiktok":
      return "https://www.tiktok.com/";
    case "youtube":
      return "https://www.youtube.com/";
    case "facebook":
      return "https://www.facebook.com/";
    case "twitter":
    case "x":
      return "https://x.com/";
    case "reddit":
      return "https://www.reddit.com/";
    case "pinterest":
      return "https://www.pinterest.com/";
    case "twitch":
      return "https://www.twitch.tv/";
    case "vimeo":
      return "https://vimeo.com/";
    case "soundcloud":
      return "https://soundcloud.com/";
    case "threads":
      return "https://www.threads.com/";
    case "instagram":
    case "instagram-post":
    case "instagram-reel":
    case "instagram-story":
      return "https://www.instagram.com/";
    default:
      return "https://www.google.com/";
  }
}

function acceptFor(item: MediaItem): string {
  if (item.kind === "image") {
    return "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";
  }
  if (item.kind === "audio") {
    return "audio/mpeg,audio/*;q=0.9,*/*;q=0.8";
  }
  return "video/mp4,video/*;q=0.9,*/*;q=0.8";
}

function minimumSizeFor(kind: MediaItem["kind"]): number {
  switch (kind) {
    case "image":
      return 256;
    case "audio":
      return 1024;
    default:
      return 2048;
  }
}

let permissionGranted = false;

async function ensureMediaLibraryPermission(): Promise<boolean> {
  if (permissionGranted) return true;
  const { status } = await requestPermissionsAsync(true);
  permissionGranted = status === "granted";
  return permissionGranted;
}

interface DownloadFirstWorkingParams {
  urls: string[];
  target: File;
  headers: Record<string, string>;
  minimumSize: number;
  onProgress?: (progress: number) => void;
}

async function downloadFirstWorking({
  urls,
  target,
  headers,
  minimumSize,
  onProgress,
}: DownloadFirstWorkingParams): Promise<File> {
  const candidates = [...new Set(urls.filter((url) => url.length > 0))];
  if (candidates.length === 0) {
    throw new Error("No download URL was available for this media item.");
  }

  let lastError: unknown;
  for (const url of candidates) {
    try {
      if (target.exists) target.delete();
      const downloaded = await File.downloadFileAsync(url, target, {
        headers,
        idempotent: true,
        onProgress: ({ bytesWritten, totalBytes }) => {
          const progress = totalBytes > 0 ? bytesWritten / totalBytes : 0;
          onProgress?.(Math.max(0, Math.min(1, progress)));
        },
      });
      const size = downloaded.size ?? 0;
      if (!downloaded.exists || size < minimumSize) {
        throw new Error(
          "Downloaded file is empty or invalid. The link may have expired - try again.",
        );
      }
      return downloaded;
    } catch (error) {
      lastError = error;
      try {
        if (target.exists) target.delete();
      } catch {
        // Nothing left to clean up for this candidate.
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Could not download the media file.");
}

interface DownloadHlsParams {
  urls: string[];
  target: File;
  headers: Record<string, string>;
  minimumSize: number;
  onProgress?: (progress: number) => void;
}

async function downloadHls({
  urls,
  target,
  headers,
  minimumSize,
  onProgress,
}: DownloadHlsParams): Promise<File> {
  const candidates = [...new Set(urls.filter((url) => url.length > 0))];
  if (candidates.length === 0) {
    throw new Error("No download URL was available for this media item.");
  }
  const playlistHeaders = {
    ...headers,
    Accept: "application/vnd.apple.mpegurl,application/x-mpegURL,*/*",
  };
  let lastError: unknown;

  for (const candidate of candidates) {
    try {
      if (target.exists) target.delete();
      target.create({ overwrite: true, intermediates: true });

      const playlistResponse = await fetchWithTimeout(
        candidate,
        { headers: playlistHeaders },
        30_000,
      );
      if (!playlistResponse.ok) {
        throw new Error(
          `Media server refused the download (status ${playlistResponse.status}).`,
        );
      }
      const playlistText = await playlistResponse.text();
      if (!playlistText.includes("#EXTM3U")) {
        throw new Error(
          "The media playlist was invalid or has expired - try again.",
        );
      }

      let mediaUrl = playlistResponse.url || candidate;
      let mediaText = playlistText;
      if (playlistText.includes("#EXT-X-STREAM-INF")) {
        const master = parseHlsMasterPlaylist(playlistText, mediaUrl);
        const variant = selectHlsVariant(master.variants);
        if (!variant) {
          throw new Error(
            "The media playlist didn't contain a playable video stream.",
          );
        }
        const variantResponse = await fetchWithTimeout(
          variant.url,
          { headers: playlistHeaders },
          30_000,
        );
        if (!variantResponse.ok) {
          throw new Error(
            `Media server refused the download (status ${variantResponse.status}).`,
          );
        }
        mediaUrl = variantResponse.url || variant.url;
        mediaText = await variantResponse.text();
        if (!mediaText.includes("#EXTM3U")) {
          throw new Error(
            "The media playlist was invalid or has expired - try again.",
          );
        }
      }

      const media = parseHlsMediaPlaylist(mediaText, mediaUrl);
      if (media.encrypted) {
        throw new Error(
          "This stream is encrypted and can't be downloaded on-device.",
        );
      }
      if (media.segments.length === 0) {
        throw new Error("The media playlist didn't contain any segments.");
      }

      const handle = target.open(FileMode.Append);
      try {
        const writeSegment = async (url: string) => {
          const response = await fetchWithTimeout(url, { headers }, 60_000);
          if (!response.ok) {
            throw new Error(
              `Media server refused the download (status ${response.status}).`,
            );
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.byteLength === 0) {
            throw new Error("A media segment was empty.");
          }
          handle.writeBytes(bytes);
        };

        if (media.init) {
          await writeSegment(media.init);
        }
        const totalDuration = media.segments.reduce(
          (sum, segment) => sum + (segment.duration || 1),
          0,
        );
        let completedDuration = 0;
        for (const segment of media.segments) {
          await writeSegment(segment.url);
          completedDuration += segment.duration || 1;
          onProgress?.(
            Math.max(0, Math.min(1, completedDuration / totalDuration)),
          );
        }
      } finally {
        handle.close();
      }

      const size = target.size ?? 0;
      if (!target.exists || size < minimumSize) {
        throw new Error(
          "Downloaded file is empty or invalid. The link may have expired - try again.",
        );
      }
      return target;
    } catch (error) {
      lastError = error;
      try {
        if (target.exists) target.delete();
      } catch {
        // Nothing left to clean up for this candidate.
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Could not download the media file.");
}

export interface DownloadMediaItemParams {
  item: MediaItem;
  filename: string;
  platform: Platform;
  cookies?: string;
  onProgress?: (progress: number) => void;
  onPhase?: (phase: "downloading" | "saving") => void;
}

export interface DownloadItemResult extends SavedMedia {
  fileSize: number;
}

function mapDownloadError(error: unknown): Error {
  const rawMessage =
    error instanceof Error ? error.message : "Unknown error during download";
  const statusMatch = rawMessage.match(/\b([1-5]\d{2})\b/);
  if (statusMatch) {
    if (statusMatch[1] === "403" || statusMatch[1] === "401") {
      return new Error(
        `Media server refused the download (status ${statusMatch[1]}). The link may have expired or be private - try again.`,
      );
    }
    return new Error(
      `Media server refused the download (status ${statusMatch[1]}). The link may have expired - try again.`,
    );
  }
  if (
    rawMessage.toLowerCase().includes("network") ||
    rawMessage.toLowerCase().includes("failed to fetch") ||
    rawMessage.toLowerCase().includes("socket")
  ) {
    return new Error(
      "Network error while downloading. Check your connection and retry.",
    );
  }
  return error instanceof Error ? error : new Error(rawMessage);
}
export async function downloadMediaItem(
  params: DownloadMediaItemParams,
): Promise<DownloadItemResult> {
  const { item, filename, platform, cookies, onProgress, onPhase } = params;
  onPhase?.("downloading");

  const file = new File(Paths.cache, filename);
  const headers: Record<string, string> = {
    "User-Agent": MOBILE_UA,
    Referer: refererFor(platform),
    Accept: acceptFor(item),
  };
  if (cookies) headers.Cookie = cookies;

  const needsMux = Boolean(item.audioUrl);
  const isHls = Boolean(item.hls);
  let videoFile: File | null = null;
  let audioFile: File | null = null;
  let outputFile: File | null = null;
  let downloaded: File | null = null;
  let remuxedVideo: File | null = null;
  let remuxedAudio: File | null = null;

  try {
    videoFile =
      needsMux || isHls ? new File(Paths.cache, `video-${filename}`) : file;
    const videoProgressScale = needsMux
      ? isHls
        ? 0.65
        : 0.78
      : isHls
        ? 0.88
        : 1;

    if (isHls) {
      await downloadHls({
        urls: [item.url, ...(item.fallbackUrls ?? [])],
        target: videoFile,
        headers,
        minimumSize: minimumSizeFor(item.kind),
        onProgress: (progress) => {
          onProgress?.(progress * videoProgressScale);
        },
      });
    } else {
      await downloadFirstWorking({
        urls: [item.url, ...(item.fallbackUrls ?? [])],
        target: videoFile,
        headers,
        minimumSize: minimumSizeFor(item.kind),
        onProgress: (progress) => {
          onProgress?.(needsMux ? progress * 0.78 : progress);
        },
      });
    }

    if (needsMux && item.audioUrl) {
      const audioName = `audio-${filename.replace(/\.[^.]+$/, "")}.${item.audioExtension ?? "m4a"}`;
      const audioHeaders: Record<string, string> = {
        ...headers,
        Accept: "audio/mp4,audio/*;q=0.9,*/*;q=0.8",
      };
      audioFile = new File(Paths.cache, audioName);
      const audioProgressStart = isHls ? 0.65 : 0.78;
      const audioProgressSpan = 0.17;
      if (item.audioHls) {
        await downloadHls({
          urls: [item.audioUrl, ...(item.audioFallbackUrls ?? [])],
          target: audioFile,
          headers: audioHeaders,
          minimumSize: 1024,
          onProgress: (progress) => {
            onProgress?.(audioProgressStart + progress * audioProgressSpan);
          },
        });
      } else {
        await downloadFirstWorking({
          urls: [item.audioUrl, ...(item.audioFallbackUrls ?? [])],
          target: audioFile,
          headers: audioHeaders,
          minimumSize: 1024,
          onProgress: (progress) => {
            onProgress?.(audioProgressStart + progress * audioProgressSpan);
          },
        });
      }

      let videoForMux = videoFile;
      let audioForMux = audioFile;
      if (isHls) {
        remuxedVideo = new File(
          Paths.cache,
          `mux-video-${filename.replace(/\.[^.]+$/, "")}.${item.extension ?? "mp4"}`,
        );
        await remuxMedia(videoFile.uri, remuxedVideo.uri);
        videoForMux = remuxedVideo;
      }
      if (item.audioHls) {
        remuxedAudio = new File(
          Paths.cache,
          `mux-audio-${filename.replace(/\.[^.]+$/, "")}.${item.audioExtension ?? "m4a"}`,
        );
        await remuxMedia(audioFile.uri, remuxedAudio.uri);
        audioForMux = remuxedAudio;
      }
      onProgress?.(0.9);
      // Use the final filename so the gallery asset keeps the expected name.
      outputFile = file;
      await muxVideoAudio(videoForMux.uri, audioForMux.uri, outputFile.uri);
      onProgress?.(0.96);
      downloaded = outputFile;
    } else if (isHls) {
      outputFile = file;
      await remuxMedia(videoFile.uri, outputFile.uri);
      onProgress?.(0.96);
      downloaded = outputFile;
    } else {
      downloaded = videoFile;
    }

    const size = downloaded.size ?? 0;
    if (!downloaded.exists || size < minimumSizeFor(item.kind)) {
      throw new Error(
        "Downloaded file is empty or invalid. The link may have expired - try again.",
      );
    }

    const hasPermission = await ensureMediaLibraryPermission();
    if (!hasPermission) {
      throw new Error(
        "Storage permission denied - enable it in Settings to save media to your gallery.",
      );
    }

    onPhase?.("saving");
    const saved = await saveToYoinkAlbum(downloaded.uri);
    return { ...saved, fileSize: size };
  } catch (error) {
    permissionGranted = false;
    throw mapDownloadError(error);
  } finally {
    for (const temp of [
      videoFile,
      audioFile,
      remuxedVideo,
      remuxedAudio,
      downloaded,
      outputFile,
      file,
    ]) {
      try {
        if (temp?.exists) temp.delete();
      } catch {
        // Already gone - nothing to clean up.
      }
    }
  }
}
