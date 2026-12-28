import { useEffect, useMemo, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native";
import { IconCheck, IconX } from "tabler-icons-react-native";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { OptionChips } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import type { ExtractResult, MediaItem } from "@/features/extractor/types";
import { platformLabel } from "@/features/extractor/types";
import {
  AUDIO_FORMAT_OPTIONS,
  type AudioFormat,
  type CarouselMode,
  type DownloadPreferences,
  MEDIA_TYPE_OPTIONS,
  type MediaTypePreference,
  normalizePreferences,
  VIDEO_QUALITY_OPTIONS,
  type VideoQuality,
} from "@/features/preferences/types";
import { cn } from "@/lib/utils";

interface DownloadPreferencesSheetProps {
  visible: boolean;
  extraction: ExtractResult | null;
  initialPreferences: DownloadPreferences;
  onClose: () => void;
  onConfirm: (prefs: DownloadPreferences, remember: boolean) => void;
}

function primaryItemsFor(
  extraction: ExtractResult,
  mediaType: MediaTypePreference,
): MediaItem[] {
  const videos = extraction.items.filter((item) => item.kind === "video");
  const images = extraction.items.filter((item) => item.kind === "image");
  const audios = extraction.items.filter((item) => item.kind === "audio");
  switch (mediaType) {
    case "video":
      return videos;
    case "images":
      return images;
    case "audio":
      return audios;
    default: {
      const visuals = extraction.items.filter(
        (item) => item.kind === "video" || item.kind === "image",
      );
      if (visuals.length > 0) return visuals;
      return audios;
    }
  }
}

function defaultSelectedIds(
  extraction: ExtractResult,
  prefs: DownloadPreferences,
): string[] {
  const primary = primaryItemsFor(extraction, prefs.mediaType);
  if (prefs.carouselMode === "first") {
    return primary.slice(0, 1).map((item) => item.id);
  }
  if (prefs.carouselMode === "selected" && prefs.selectedItemIds?.length) {
    const selected = new Set(prefs.selectedItemIds);
    const filtered = primary
      .filter((item) => selected.has(item.id))
      .map((item) => item.id);
    if (filtered.length > 0) return filtered;
  }
  return primary.map((item) => item.id);
}

export function DownloadPreferencesSheet({
  visible,
  extraction,
  initialPreferences,
  onClose,
  onConfirm,
}: DownloadPreferencesSheetProps) {
  const [prefs, setPrefs] = useState<DownloadPreferences>(() =>
    normalizePreferences(initialPreferences),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    if (!visible || !extraction) return;
    const next = normalizePreferences(initialPreferences);
    const hasVideo = extraction.items.some((item) => item.kind === "video");
    const hasImage = extraction.items.some((item) => item.kind === "image");
    const hasAudio = extraction.items.some((item) => item.kind === "audio");
    if (next.mediaType === "video" && !hasVideo) next.mediaType = "auto";
    if (next.mediaType === "images" && !hasImage) next.mediaType = "auto";
    if (next.mediaType === "audio" && !hasAudio && !hasVideo) {
      next.mediaType = "auto";
    }
    setPrefs(next);
    setSelectedIds(new Set(defaultSelectedIds(extraction, next)));
    setRemember(false);
    // Only reset when the sheet opens, the extraction changes, or defaults change.
  }, [visible, extraction, initialPreferences]);

  const availableMediaTypes = useMemo(() => {
    if (!extraction) return MEDIA_TYPE_OPTIONS;
    const hasVideo = extraction.items.some((item) => item.kind === "video");
    const hasImage = extraction.items.some((item) => item.kind === "image");
    const hasAudio = extraction.items.some((item) => item.kind === "audio");
    return MEDIA_TYPE_OPTIONS.filter((option) => {
      if (option.value === "auto") return true;
      if (option.value === "video") return hasVideo;
      if (option.value === "images") return hasImage;
      if (option.value === "audio") return hasAudio || hasVideo;
      return false;
    });
  }, [extraction]);

  const hasVideo =
    extraction?.items.some((item) => item.kind === "video") ?? false;
  const extraAudioItems = useMemo(
    () =>
      extraction?.items.filter(
        (item) => item.kind === "audio" && item.extraAudio,
      ) ?? [],
    [extraction],
  );
  const primaryItems = useMemo(
    () => (extraction ? primaryItemsFor(extraction, prefs.mediaType) : []),
    [extraction, prefs.mediaType],
  );

  if (!extraction) return null;

  const coverUrl =
    extraction.coverUrl ??
    extraction.items[0]?.thumbnailUrl ??
    extraction.items.find((item) => item.kind === "image")?.url;

  const selectedPrimary = primaryItems.filter((item) =>
    selectedIds.has(item.id),
  );
  const selectionActive =
    primaryItems.length > 1 && prefs.mediaType !== "audio";
  const downloadableCount =
    prefs.mediaType === "audio"
      ? extraction.items.filter((item) => item.kind === "audio").length ||
        (hasVideo ? 1 : 0)
      : selectedPrimary.length +
        (prefs.includeAudio && extraAudioItems.length > 0
          ? extraAudioItems.length
          : 0);

  const hasSelection = !selectionActive || selectedIds.size > 0;

  const setMediaType = (mediaType: MediaTypePreference) => {
    const next = { ...prefs, mediaType };
    setPrefs(next);
    setSelectedIds(new Set(defaultSelectedIds(extraction, next)));
  };

  const toggleItem = (id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(primaryItems.map((item) => item.id)));
  };

  const selectFirst = () => {
    setSelectedIds(new Set(primaryItems.slice(0, 1).map((item) => item.id)));
  };

  const handleConfirm = () => {
    const finalPrimary =
      prefs.mediaType === "audio"
        ? []
        : primaryItems.filter((item) => selectedIds.has(item.id));
    let carouselMode: CarouselMode = "all";
    let selectedItemIds: string[] | undefined;
    if (prefs.mediaType !== "audio" && primaryItems.length > 1) {
      if (finalPrimary.length === primaryItems.length) {
        carouselMode = "all";
      } else {
        carouselMode = "selected";
        selectedItemIds = finalPrimary.map((item) => item.id);
      }
    }
    onConfirm(
      normalizePreferences({
        ...prefs,
        carouselMode,
        selectedItemIds,
      }),
      remember,
    );
  };

  const itemCountLabel = () => {
    if (prefs.mediaType === "audio") return "Audio only";
    const count = selectedPrimary.length || primaryItems.length;
    const kinds = new Set(primaryItems.map((item) => item.kind));
    if (kinds.size > 1) return `${count} item${count === 1 ? "" : "s"}`;
    const kind =
      prefs.mediaType === "images" || kinds.has("image") ? "photo" : "video";
    return `${count} ${kind}${count === 1 ? "" : "s"}`;
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <View className="mb-3 flex-row items-center justify-between">
        <View>
          <Text variant="title" className="text-[17px]">
            Download preferences
          </Text>
          <Text variant="caption" className="mt-0.5 text-muted-foreground">
            Choose what to save from this link
          </Text>
        </View>
        <TouchableOpacity
          onPress={onClose}
          className="rounded-md bg-popover p-2"
          accessibilityLabel="Close preferences"
        >
          <Icon as={IconX} size={18} className="text-muted-foreground" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 8 }}
      >
        <View className="mb-4 flex-row items-center gap-3 rounded-lg border border-border bg-background/60 p-3">
          {coverUrl ? (
            <Image
              source={{ uri: coverUrl }}
              className="h-14 w-14 rounded-md bg-popover"
              resizeMode="cover"
            />
          ) : (
            <View className="h-14 w-14 items-center justify-center rounded-md bg-popover">
              <Text
                variant="mono"
                className="text-[10px] text-muted-foreground"
              >
                {platformLabel(extraction.platform)}
              </Text>
            </View>
          )}
          <View className="flex-1">
            <Text variant="body" className="font-semibold" numberOfLines={1}>
              {extraction.author || extraction.title || "Media"}
            </Text>
            <Text
              variant="caption"
              className="mt-0.5 text-muted-foreground"
              numberOfLines={1}
            >
              {platformLabel(extraction.platform)} · {itemCountLabel()}
              {extraAudioItems.length > 0 && prefs.mediaType !== "audio"
                ? " · has audio"
                : ""}
            </Text>
            {extraction.title && extraction.author ? (
              <Text
                variant="caption"
                className="mt-0.5 text-muted-foreground"
                numberOfLines={1}
              >
                {extraction.title}
              </Text>
            ) : null}
          </View>
        </View>

        <Text className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Format
        </Text>
        <OptionChips
          options={availableMediaTypes}
          value={prefs.mediaType}
          onChange={setMediaType}
          className="mb-4"
        />

        {prefs.mediaType === "audio" && (
          <>
            <Text className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Audio format
            </Text>
            <OptionChips
              options={AUDIO_FORMAT_OPTIONS}
              value={prefs.audioFormat}
              onChange={(value: AudioFormat) =>
                setPrefs((p) => ({ ...p, audioFormat: value }))
              }
              className="mb-4"
            />
            {!extraction.items.some((item) => item.kind === "audio") && (
              <Text variant="caption" className="mb-4 text-muted-foreground">
                Audio will be extracted from the video using the media resolver.
              </Text>
            )}
          </>
        )}

        {(prefs.mediaType === "video" ||
          (prefs.mediaType === "auto" && hasVideo)) && (
          <>
            <Text className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Video quality
            </Text>
            <OptionChips
              options={VIDEO_QUALITY_OPTIONS}
              value={prefs.videoQuality}
              onChange={(value: VideoQuality) =>
                setPrefs((p) => ({ ...p, videoQuality: value }))
              }
              className="mb-4"
            />
          </>
        )}

        {selectionActive && primaryItems.length > 0 && (
          <View className="mb-4">
            <View className="mb-2 flex-row items-center justify-between">
              <Text className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Items ({selectedIds.size}/{primaryItems.length})
              </Text>
              <View className="flex-row gap-2">
                <TouchableOpacity onPress={selectAll}>
                  <Text
                    variant="caption"
                    className="font-semibold text-primary"
                  >
                    All
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={selectFirst}>
                  <Text
                    variant="caption"
                    className="font-semibold text-primary"
                  >
                    First only
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {primaryItems.map((item, index) => {
                const selected = selectedIds.has(item.id);
                const thumb =
                  item.thumbnailUrl ??
                  (item.kind === "image" ? item.url : extraction.coverUrl);
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => toggleItem(item.id)}
                    className={cn(
                      "h-28 w-20 overflow-hidden rounded-lg border-2 bg-popover",
                      selected ? "border-primary" : "border-border",
                    )}
                  >
                    {thumb ? (
                      <Image
                        source={{ uri: thumb }}
                        className="h-full w-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <View className="h-full w-full items-center justify-center">
                        <Text
                          variant="mono"
                          className="text-[10px] text-muted-foreground"
                        >
                          {item.kind}
                        </Text>
                      </View>
                    )}
                    <View className="absolute left-1 top-1 rounded bg-background/70 px-1.5 py-0.5">
                      <Text
                        variant="mono"
                        className="text-[9px] text-foreground"
                      >
                        {index + 1}
                      </Text>
                    </View>
                    <View
                      className={cn(
                        "absolute right-1 top-1 h-5 w-5 items-center justify-center rounded-full border",
                        selected
                          ? "border-primary bg-primary"
                          : "border-foreground/70 bg-background/50",
                      )}
                    >
                      {selected && (
                        <Icon
                          as={IconCheck}
                          size={12}
                          className="text-foreground"
                        />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {prefs.mediaType !== "audio" && (
          <View className="mb-4 flex-row items-center justify-between rounded-lg border border-border bg-background/60 p-3">
            <View className="mr-3 flex-1">
              <Text variant="body" className="font-medium">
                Include audio
              </Text>
              <Text variant="caption" className="mt-0.5 text-muted-foreground">
                {extraAudioItems.length > 0
                  ? "Save the post's audio track alongside the images."
                  : "Keep sound in videos. Turn off to request muted video where the media resolver supports it."}
              </Text>
            </View>
            <Switch
              checked={prefs.includeAudio}
              onCheckedChange={(checked) =>
                setPrefs((p) => ({ ...p, includeAudio: checked }))
              }
            />
          </View>
        )}

        <View className="mb-4 flex-row items-center justify-between rounded-lg border border-border bg-background/60 p-3">
          <View className="mr-3 flex-1">
            <Text variant="body" className="font-medium">
              Skip this sheet next time
            </Text>
            <Text variant="caption" className="mt-0.5 text-muted-foreground">
              Save these choices as your defaults. You can change this anytime
              in Settings.
            </Text>
          </View>
          <Switch checked={remember} onCheckedChange={setRemember} />
        </View>

        <View className="flex-row gap-2">
          <Button variant="secondary" className="flex-1" onPress={onClose}>
            <Text>Cancel</Text>
          </Button>
          <Button
            className="flex-[2]"
            disabled={!hasSelection}
            onPress={handleConfirm}
          >
            <Text>
              {downloadableCount > 1
                ? `Download ${downloadableCount} items`
                : "Download"}
            </Text>
          </Button>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}
