import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  TouchableOpacity,
  View,
} from "react-native";
import {
  IconAlertTriangle,
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandPinterest,
  IconBrandReddit,
  IconBrandSoundcloud,
  IconBrandThreads,
  IconBrandTiktok,
  IconBrandTwitch,
  IconBrandVimeo,
  IconBrandX,
  IconBrandYoutube,
  IconClipboard,
  IconX,
} from "tabler-icons-react-native";
import { DownloadPreferencesSheet } from "@/components/core/DownloadPreferencesSheet";
import { LinkInput } from "@/components/core/LinkInput";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { enqueueDownload } from "@/features/downloads/services/queue";
import {
  cacheExtraction,
  detectPlatform,
  extractMedia,
  normalizeSourceUrl,
} from "@/features/extractor/router";
import type { ExtractResult } from "@/features/extractor/types";
import { platformLabel } from "@/features/extractor/types";
import {
  type DownloadPreferences,
  normalizePreferences,
  preferencesToDefaults,
} from "@/features/preferences/types";
import { FOREGROUND } from "@/lib/colors";
import { useSettingsStore } from "@/stores/settingsStore";

interface PreviewState {
  url: string;
  extraction: ExtractResult;
  preferences: DownloadPreferences;
}

const SUPPORTED_PLATFORMS = [
  { label: "YouTube", icon: IconBrandYoutube },
  { label: "Instagram", icon: IconBrandInstagram },
  { label: "TikTok", icon: IconBrandTiktok },
  { label: "Facebook", icon: IconBrandFacebook },
  { label: "X", icon: IconBrandX },
  { label: "Reddit", icon: IconBrandReddit },
  { label: "Pinterest", icon: IconBrandPinterest },
  { label: "Threads", icon: IconBrandThreads },
  { label: "Vimeo", icon: IconBrandVimeo },
  { label: "Twitch", icon: IconBrandTwitch },
  { label: "SoundCloud", icon: IconBrandSoundcloud },
];

export default function HomeScreen() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [clipboardSuggestion, setClipboardSuggestion] = useState<string | null>(
    null,
  );
  const lastSuggestionRef = useRef<string | null>(null);
  const urlRef = useRef(url);
  urlRef.current = url;
  const router = useRouter();

  const askBeforeDownload = useSettingsStore(
    (state) => state.askBeforeDownload,
  );
  const defaultPreferences = useSettingsStore(
    (state) => state.defaultPreferences,
  );
  const clipboardSuggestions = useSettingsStore(
    (state) => state.clipboardSuggestions,
  );
  const updateSettings = useSettingsStore((state) => state.updateSettings);

  const detected = useMemo(() => {
    if (!url.trim()) return null;
    const normalized = normalizeSourceUrl(url);
    if (!/^https?:\/\//i.test(normalized)) return null;
    return detectPlatform(normalized);
  }, [url]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!clipboardSuggestions) {
        setClipboardSuggestion(null);
        return () => {
          active = false;
        };
      }
      (async () => {
        try {
          const text = await Clipboard.getStringAsync();
          if (!active || !text) return;
          const candidate = normalizeSourceUrl(text);
          if (
            /^https?:\/\//i.test(candidate) &&
            candidate !== urlRef.current.trim() &&
            candidate !== lastSuggestionRef.current
          ) {
            lastSuggestionRef.current = candidate;
            setClipboardSuggestion(candidate);
          }
        } catch {
          // Clipboard access can be unavailable or denied on some devices.
        }
      })();
      return () => {
        active = false;
      };
    }, [clipboardSuggestions]),
  );

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) {
      setUrl(normalizeSourceUrl(text));
      setClipboardSuggestion(null);
      setError(null);
    }
  };

  const handleClear = () => {
    setUrl("");
    setError(null);
  };

  const startDownload = (
    sourceUrl: string,
    preferences: DownloadPreferences,
  ) => {
    Keyboard.dismiss();
    enqueueDownload(sourceUrl, { preferences, notify: true });
    setUrl("");
    setError(null);
    setClipboardSuggestion(null);
    router.push("/(tabs)/queue");
  };

  const handleDownload = async () => {
    if (!url.trim() || busy) return;
    const sourceUrl = normalizeSourceUrl(url);
    if (!/^https?:\/\//i.test(sourceUrl)) {
      setError("Paste a valid link starting with http:// or https://");
      return;
    }

    Keyboard.dismiss();
    setError(null);
    const preferences = normalizePreferences(defaultPreferences);

    if (!askBeforeDownload) {
      startDownload(sourceUrl, preferences);
      return;
    }

    setBusy(true);
    try {
      const extraction = await extractMedia(sourceUrl, {
        mediaType: preferences.mediaType,
        videoQuality: preferences.videoQuality,
        audioFormat: preferences.audioFormat,
        includeAudio: preferences.includeAudio,
      });
      cacheExtraction(sourceUrl, preferences, extraction);
      setPreview({ url: sourceUrl, extraction, preferences });
    } catch (extractError) {
      setError(
        extractError instanceof Error
          ? extractError.message
          : "Couldn't read that link. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSheetConfirm = (
    preferences: DownloadPreferences,
    remember: boolean,
  ) => {
    if (!preview) return;
    if (remember) {
      updateSettings({
        askBeforeDownload: false,
        defaultPreferences: preferencesToDefaults(preferences),
      });
    }
    const sourceUrl = preview.url;
    setPreview(null);
    startDownload(sourceUrl, preferences);
  };

  return (
    <View className="flex-1 bg-background px-4 py-6">
      <Text variant="display" className="mb-1 mt-4 text-[24px]">
        Download Media
      </Text>
      <Text variant="body" className="mb-5 text-muted-foreground">
        Paste a link from YouTube, Instagram, TikTok, Facebook, X, Reddit,
        Pinterest, Threads, Vimeo, Twitch, SoundCloud, or a direct media link.
        Videos, photos, and audio all work.
      </Text>

      <View className="mb-3">
        <LinkInput
          value={url}
          onChangeText={(text) => {
            setUrl(text);
            if (error) setError(null);
          }}
          onPaste={handlePaste}
          onClear={url ? handleClear : undefined}
          onSubmit={handleDownload}
          isLoading={busy}
        />
        {detected && (
          <View className="mt-2 flex-row items-center gap-2 self-start rounded-full border border-border bg-card px-3 py-1">
            <View className="h-1.5 w-1.5 rounded-full bg-primary" />
            <Text variant="caption" className="text-muted-foreground">
              Detected {platformLabel(detected)}
            </Text>
          </View>
        )}
      </View>

      {clipboardSuggestion && !url ? (
        <TouchableOpacity
          onPress={() => {
            setUrl(clipboardSuggestion);
            setClipboardSuggestion(null);
            setError(null);
          }}
          activeOpacity={0.75}
          className="mb-3 flex-row items-center gap-2 rounded-lg border border-border bg-card p-3"
        >
          <Icon as={IconClipboard} size={16} className="text-primary" />
          <View className="flex-1">
            <Text variant="caption" className="font-semibold text-foreground">
              Link on clipboard
            </Text>
            <Text
              variant="mono"
              className="mt-0.5 text-muted-foreground"
              numberOfLines={1}
            >
              {clipboardSuggestion}
            </Text>
          </View>
          <TouchableOpacity
            onPress={(event) => {
              event.stopPropagation();
              setClipboardSuggestion(null);
            }}
            className="p-1"
            accessibilityLabel="Dismiss clipboard suggestion"
          >
            <Icon as={IconX} size={16} className="text-muted-foreground" />
          </TouchableOpacity>
        </TouchableOpacity>
      ) : null}

      {error ? (
        <Card className="mb-3 gap-0 border-destructive/40 bg-destructive/10 p-3 shadow-none">
          <View className="flex-row items-start gap-2">
            <Icon
              as={IconAlertTriangle}
              size={16}
              className="mt-0.5 text-destructive"
            />
            <View className="flex-1">
              <Text variant="body" className="leading-5 text-foreground">
                {error}
              </Text>
              {(error.toLowerCase().includes("resolver") ||
                error.toLowerCase().includes("api key")) && (
                <TouchableOpacity
                  onPress={() => router.push("/(tabs)/settings")}
                  className="mt-2 self-start"
                >
                  <Text
                    variant="caption"
                    className="font-semibold text-primary"
                  >
                    Open resolver settings
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </Card>
      ) : null}

      <Button onPress={handleDownload} disabled={!url.trim() || busy}>
        {busy ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator size="small" color={FOREGROUND} />
            <Text>Fetching media...</Text>
          </View>
        ) : (
          <Text>{askBeforeDownload ? "Fetch & choose" : "Download"}</Text>
        )}
      </Button>

      <Pressable
        onPress={() => router.push("/(tabs)/settings")}
        className="mt-3 flex-row items-center justify-center gap-1 py-2"
      >
        <Text variant="caption" className="text-muted-foreground">
          {askBeforeDownload
            ? "Tip: you can skip the preferences sheet in Settings"
            : "Using your saved download preferences"}
        </Text>
      </Pressable>

      <View className="mt-4">
        <Text className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Works with
        </Text>
        <View
          className="flex-row flex-wrap items-center gap-2.5"
          accessibilityLabel="Supported platforms"
        >
          {SUPPORTED_PLATFORMS.map((platform) => (
            <View
              key={platform.label}
              accessible
              accessibilityLabel={platform.label}
              className="size-11 items-center justify-center rounded-xl border border-border bg-card"
            >
              <Icon as={platform.icon} size={22} className="text-primary" />
            </View>
          ))}
        </View>
      </View>

      <DownloadPreferencesSheet
        visible={preview !== null}
        extraction={preview?.extraction ?? null}
        initialPreferences={preview?.preferences ?? defaultPreferences}
        onClose={() => setPreview(null)}
        onConfirm={handleSheetConfirm}
      />
    </View>
  );
}
