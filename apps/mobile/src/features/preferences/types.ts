export type MediaTypePreference = "auto" | "video" | "audio" | "images";

export type VideoQuality =
  | "best"
  | "2160p"
  | "1440p"
  | "1080p"
  | "720p"
  | "480p"
  | "360p";

export type AudioFormat = "best" | "mp3" | "m4a" | "opus";

export type CarouselMode = "all" | "first" | "selected";

export interface DownloadPreferences {
  /** What kind of media to download. `auto` picks video, then images, then audio. */
  mediaType: MediaTypePreference;
  videoQuality: VideoQuality;
  audioFormat: AudioFormat;
  /** Keep audio tracks for photo carousels / request audio when available. */
  includeAudio: boolean;
  /** Which items to take from a carousel. */
  carouselMode: CarouselMode;
  /** Item ids chosen in the bottom sheet when carouselMode is `selected`. */
  selectedItemIds?: string[];
}

export const DEFAULT_DOWNLOAD_PREFERENCES: DownloadPreferences = {
  mediaType: "auto",
  videoQuality: "best",
  audioFormat: "best",
  includeAudio: true,
  carouselMode: "all",
};

export const VIDEO_QUALITY_OPTIONS: { value: VideoQuality; label: string }[] = [
  { value: "best", label: "Best" },
  { value: "2160p", label: "4K" },
  { value: "1440p", label: "1440p" },
  { value: "1080p", label: "1080p" },
  { value: "720p", label: "720p" },
  { value: "480p", label: "480p" },
  { value: "360p", label: "360p" },
];

export const AUDIO_FORMAT_OPTIONS: { value: AudioFormat; label: string }[] = [
  { value: "best", label: "Best" },
  { value: "mp3", label: "MP3" },
  { value: "m4a", label: "M4A" },
  { value: "opus", label: "Opus" },
];

export const MEDIA_TYPE_OPTIONS: {
  value: MediaTypePreference;
  label: string;
}[] = [
  { value: "auto", label: "Auto" },
  { value: "video", label: "Video" },
  { value: "audio", label: "Audio" },
  { value: "images", label: "Images" },
];

export function normalizePreferences(
  prefs?: Partial<DownloadPreferences> | null,
): DownloadPreferences {
  const base = DEFAULT_DOWNLOAD_PREFERENCES;
  if (!prefs) return { ...base };
  return {
    mediaType: prefs.mediaType ?? base.mediaType,
    videoQuality: prefs.videoQuality ?? base.videoQuality,
    audioFormat: prefs.audioFormat ?? base.audioFormat,
    includeAudio: prefs.includeAudio ?? base.includeAudio,
    carouselMode: prefs.carouselMode ?? base.carouselMode,
    selectedItemIds: prefs.selectedItemIds
      ? [...prefs.selectedItemIds]
      : undefined,
  };
}

/** Preferences excluding per-download item selections, suitable for defaults. */
export function preferencesToDefaults(
  prefs: DownloadPreferences,
): DownloadPreferences {
  const normalized = normalizePreferences(prefs);
  return {
    mediaType: normalized.mediaType,
    videoQuality: normalized.videoQuality,
    audioFormat: normalized.audioFormat,
    includeAudio: normalized.includeAudio,
    // Per-post item selections can't be reused as global defaults.
    carouselMode:
      normalized.carouselMode === "selected" ? "all" : normalized.carouselMode,
    selectedItemIds: undefined,
  };
}

/** Key used to match a cached preview extraction with a queued download. */
export function extractionPreferenceKey(
  prefs?: Partial<DownloadPreferences>,
): string {
  const p = normalizePreferences(prefs);
  return [
    p.mediaType,
    p.videoQuality,
    p.audioFormat,
    p.includeAudio ? "audio" : "mute",
  ].join("|");
}
