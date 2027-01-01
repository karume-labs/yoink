import type React from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native";
import { IconRotateClockwise } from "tabler-icons-react-native";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { OptionChips } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import {
  AUDIO_FORMAT_OPTIONS,
  type AudioFormat,
  MEDIA_TYPE_OPTIONS,
  type MediaTypePreference,
  VIDEO_QUALITY_OPTIONS,
  type VideoQuality,
} from "@/features/preferences/types";
import { MUTED_FOREGROUND } from "@/lib/colors";
import { configureNotifications } from "@/services/Notifications";
import { useSettingsStore } from "@/stores/settingsStore";

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="mb-6">
      <Text className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </Text>
      <View className="gap-3 rounded-lg border border-border bg-card p-4">
        {children}
      </View>
    </View>
  );
}

function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="flex-1">
        <Text variant="body" className="font-medium">
          {label}
        </Text>
        {description ? (
          <Text
            variant="caption"
            className="mt-0.5 leading-4 text-muted-foreground"
          >
            {description}
          </Text>
        ) : null}
      </View>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </View>
  );
}

export default function SettingsScreen() {
  const settings = useSettingsStore();
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const updateDefaultPreferences = useSettingsStore(
    (state) => state.updateDefaultPreferences,
  );
  const resetSettings = useSettingsStore((state) => state.resetSettings);

  const prefs = settings.defaultPreferences;

  const toggleNotifications = async (checked: boolean) => {
    if (checked) {
      const granted = await configureNotifications();
      updateSettings({ notificationsEnabled: granted });
      if (!granted) {
        Alert.alert(
          "Notifications are off",
          "Enable notifications for Yoink in your device settings to get download alerts.",
        );
      }
      return;
    }
    updateSettings({ notificationsEnabled: false });
  };

  const confirmReset = () => {
    Alert.alert(
      "Reset settings?",
      "This restores the default download preferences, resolver URL, credits preference, and clears the saved Instagram cookie. Your downloads and history are not affected.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: () => resetSettings(),
        },
      ],
    );
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        className="flex-1 bg-background"
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Section title="Download flow">
          <SwitchRow
            label="Ask before downloading"
            description="Show the preferences sheet after reading a link. Turn off to download immediately using your saved defaults."
            checked={settings.askBeforeDownload}
            onCheckedChange={(checked) =>
              updateSettings({ askBeforeDownload: checked })
            }
          />
          <SwitchRow
            label="Suggest clipboard links"
            description="Offer a shortcut when there's a link on your clipboard."
            checked={settings.clipboardSuggestions}
            onCheckedChange={(checked) =>
              updateSettings({ clipboardSuggestions: checked })
            }
          />
        </Section>

        <Section title="Default format">
          <View>
            <Text variant="body" className="mb-2 font-medium">
              Media type
            </Text>
            <OptionChips
              options={MEDIA_TYPE_OPTIONS}
              value={prefs.mediaType}
              onChange={(mediaType: MediaTypePreference) =>
                updateDefaultPreferences({ mediaType })
              }
            />
            <Text
              variant="caption"
              className="mt-2 leading-4 text-muted-foreground"
            >
              Auto saves video when available, otherwise photos, otherwise
              audio.
            </Text>
          </View>

          <View>
            <Text variant="body" className="mb-2 font-medium">
              Video quality
            </Text>
            <OptionChips
              options={VIDEO_QUALITY_OPTIONS}
              value={prefs.videoQuality}
              onChange={(videoQuality: VideoQuality) =>
                updateDefaultPreferences({ videoQuality })
              }
            />
          </View>

          {prefs.mediaType === "audio" && (
            <View>
              <Text variant="body" className="mb-2 font-medium">
                Audio format
              </Text>
              <OptionChips
                options={AUDIO_FORMAT_OPTIONS}
                value={prefs.audioFormat}
                onChange={(audioFormat: AudioFormat) =>
                  updateDefaultPreferences({ audioFormat })
                }
              />
            </View>
          )}

          <SwitchRow
            label="Include audio"
            description="Save audio tracks from photo carousels and keep sound where available."
            checked={prefs.includeAudio}
            onCheckedChange={(includeAudio) =>
              updateDefaultPreferences({ includeAudio })
            }
          />

          <SwitchRow
            label="Download all carousel items"
            description="When off, only the first item in a carousel is downloaded."
            checked={prefs.carouselMode !== "first"}
            onCheckedChange={(checked) =>
              updateDefaultPreferences({
                carouselMode: checked ? "all" : "first",
              })
            }
          />
        </Section>

        <Section title="Retries & failures">
          <SwitchRow
            label="Auto-retry failed downloads"
            description="Failed downloads are retried automatically with backoff and stay in the Queue tab for manual retry."
            checked={settings.autoRetry}
            onCheckedChange={(autoRetry) => updateSettings({ autoRetry })}
          />
          <View>
            <Text variant="body" className="mb-2 font-medium">
              Max automatic retries
            </Text>
            <OptionChips
              options={["0", "1", "2", "3", "4", "5"].map((value) => ({
                value,
                label: value,
              }))}
              value={String(settings.maxRetries)}
              onChange={(value) =>
                updateSettings({ maxRetries: Number.parseInt(value, 10) })
              }
            />
          </View>
        </Section>

        <Section title="Notifications">
          <SwitchRow
            label="Download notifications"
            description="Get notified when downloads finish or fail."
            checked={settings.notificationsEnabled}
            onCheckedChange={(checked) => {
              void toggleNotifications(checked);
            }}
          />
        </Section>

        <Section title="Media resolver">
          <View>
            <Text variant="body" className="mb-2 font-medium">
              Resolver URL
            </Text>
            <Input
              value={settings.resolverUrl}
              onChangeText={(resolverUrl) => updateSettings({ resolverUrl })}
              placeholder="https://api.cobalt.tools/"
              placeholderTextColor={MUTED_FOREGROUND}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              className="rounded-md border border-border bg-background px-3 py-2 font-mono text-[12px] text-foreground"
            />
            <Text
              variant="caption"
              className="mt-2 leading-4 text-muted-foreground"
            >
              YouTube, Instagram, TikTok, Facebook, X, Reddit, Pinterest,
              Threads, Vimeo, Twitch clips and VODs, SoundCloud, and direct
              links are extracted on-device. A Cobalt-compatible resolver is
              optional for sites or formats that need server-side extraction,
              such as Twitch live streams or audio conversion. The official API
              may require an API key; you can also point this at a self-hosted
              instance.
            </Text>
          </View>

          <View>
            <Text variant="body" className="mb-2 font-medium">
              Resolver API key (optional)
            </Text>
            <Input
              value={settings.resolverApiKey}
              onChangeText={(resolverApiKey) =>
                updateSettings({ resolverApiKey })
              }
              placeholder="Api key"
              placeholderTextColor={MUTED_FOREGROUND}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              className="rounded-md border border-border bg-background px-3 py-2 font-mono text-[12px] text-foreground"
            />
          </View>
        </Section>

        <Section title="Instagram session">
          <View>
            <Text variant="body" className="mb-2 font-medium">
              Session cookie (optional)
            </Text>
            <Input
              value={settings.instagramCookie}
              onChangeText={(instagramCookie) =>
                updateSettings({ instagramCookie })
              }
              placeholder="sessionid=..."
              placeholderTextColor={MUTED_FOREGROUND}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              className="min-h-20 rounded-md border border-border bg-background px-3 py-2 font-mono text-[12px] text-foreground"
            />
            <Text
              variant="caption"
              className="mt-2 leading-4 text-muted-foreground"
            >
              Used for Instagram stories and richer carousel/audio metadata.
              Paste only the sessionid value or the full sessionid=... string.
            </Text>
          </View>
        </Section>

        <TouchableOpacity
          onPress={confirmReset}
          className="flex-row items-center justify-center gap-2 rounded-lg border border-border bg-card p-3"
        >
          <Icon
            as={IconRotateClockwise}
            size={16}
            className="text-muted-foreground"
          />
          <Text variant="body" className="text-muted-foreground">
            Reset settings
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
