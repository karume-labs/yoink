import type { ExtractResult, MediaItem } from "@/features/extractor/types";
import type { DownloadPreferences } from "@/features/preferences/types";

function applyCarouselSelection(
  items: MediaItem[],
  prefs: DownloadPreferences,
): MediaItem[] {
  if (items.length <= 1) return items;
  if (prefs.carouselMode === "first") return items.slice(0, 1);
  if (prefs.carouselMode === "selected") {
    const selected = new Set(prefs.selectedItemIds ?? []);
    if (selected.size === 0) return items;
    return items.filter((item) => selected.has(item.id));
  }
  return items;
}

/**
 * Converts a raw extraction (which contains every media kind found) into the
 * concrete list of items to download for the user's preferences.
 */
export function selectMediaItems(
  extraction: ExtractResult,
  prefs: DownloadPreferences,
): MediaItem[] {
  const videos = extraction.items.filter((item) => item.kind === "video");
  const images = extraction.items.filter((item) => item.kind === "image");
  const audios = extraction.items.filter((item) => item.kind === "audio");
  const extraAudio = audios.filter((item) => item.extraAudio);
  const standaloneAudio = audios.filter((item) => !item.extraAudio);

  if (prefs.mediaType === "audio") {
    // Audio-only ignores slide selection: all audio tracks are included.
    const combined = [...standaloneAudio, ...extraAudio];
    const seen = new Set<string>();
    return combined.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  if (prefs.mediaType === "video") {
    return applyCarouselSelection(videos, prefs);
  }

  if (prefs.mediaType === "images") {
    const selectedImages = applyCarouselSelection(images, prefs);
    if (
      prefs.includeAudio &&
      selectedImages.length > 0 &&
      extraAudio.length > 0
    ) {
      return [...selectedImages, ...extraAudio];
    }
    return selectedImages;
  }

  // Auto: keep every visual item (including mixed video/photo carousels),
  // falling back to audio when the post has no visuals. Extra carousel audio
  // is appended when includeAudio is on.
  const visualItems = extraction.items.filter(
    (item) => item.kind === "video" || item.kind === "image",
  );
  if (visualItems.length > 0) {
    const selectedVisuals = applyCarouselSelection(visualItems, prefs);
    if (prefs.includeAudio && extraAudio.length > 0) {
      return [...selectedVisuals, ...extraAudio];
    }
    return selectedVisuals;
  }
  return [...standaloneAudio, ...extraAudio];
}

export function noMediaMessage(prefs: DownloadPreferences): string {
  switch (prefs.mediaType) {
    case "audio":
      return "No downloadable audio was found for this link.";
    case "video":
      return "No downloadable video was found for this link.";
    case "images":
      return "No downloadable images were found for this link.";
    default:
      return "No downloadable media was found for this link.";
  }
}
