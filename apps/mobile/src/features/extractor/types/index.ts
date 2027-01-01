import type {
  AudioFormat,
  MediaTypePreference,
  VideoQuality,
} from "@/features/preferences/types";

export type Platform =
  | "youtube"
  | "facebook"
  | "instagram"
  | "instagram-post"
  | "instagram-reel"
  | "instagram-story"
  | "tiktok"
  | "twitter"
  | "x"
  | "reddit"
  | "pinterest"
  | "threads"
  | "vimeo"
  | "twitch"
  | "soundcloud"
  | "direct"
  | "generic";

export type MediaKind = "video" | "image" | "audio";

export interface MediaItem {
  /** Stable id within an extraction result (used for carousel selection). */
  id: string;
  kind: MediaKind;
  url: string;
  /** File extension without the leading dot, e.g. "mp4", "jpg", "mp3". */
  extension?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
  title?: string;
  duration?: number;
  /** True for the audio track attached to a photo carousel post. */
  extraAudio?: boolean;
  hasAudio?: boolean;
  /**
   * Ordered alternate URLs for the same media item. The downloader tries
   * these when the primary URL expires or is rejected by the CDN.
   */
  fallbackUrls?: string[];
  /**
   * Separate audio track that must be muxed into this video before saving.
   * YouTube serves adaptive streams with video and audio split.
   */
  audioUrl?: string;
  audioExtension?: string;
  /** Ordered alternates for the separate audio track. */
  audioFallbackUrls?: string[];
  /** `url` is an HLS playlist (master or media) rather than a direct file. */
  hls?: boolean;
  /** `audioUrl` is an HLS playlist rather than a direct file. */
  audioHls?: boolean;
}

export interface ExtractOptions {
  mediaType?: MediaTypePreference;
  videoQuality?: VideoQuality;
  audioFormat?: AudioFormat;
  includeAudio?: boolean;
}

export interface ExtractResult {
  platform: Platform;
  /** The original page URL that should be stored with the download. */
  sourceUrl: string;
  title?: string;
  author?: string;
  caption?: string;
  coverUrl?: string;
  cookies?: string;
  items: MediaItem[];
}

export interface ExtractError extends Error {
  code?: string;
  retryable?: boolean;
}

export function platformLabel(platform: string): string {
  switch (platform) {
    case "instagram":
    case "instagram-post":
      return "Instagram";
    case "instagram-reel":
      return "Instagram Reel";
    case "instagram-story":
      return "Instagram Story";
    case "tiktok":
      return "TikTok";
    case "youtube":
      return "YouTube";
    case "facebook":
      return "Facebook";
    case "twitter":
    case "x":
      return "X";
    case "reddit":
      return "Reddit";
    case "pinterest":
      return "Pinterest";
    case "threads":
      return "Threads";
    case "vimeo":
      return "Vimeo";
    case "twitch":
      return "Twitch";
    case "soundcloud":
      return "SoundCloud";
    case "direct":
      return "Direct link";
    case "generic":
      return "Web";
    default:
      return platform
        ? platform.charAt(0).toUpperCase() + platform.slice(1)
        : "Unknown";
  }
}
