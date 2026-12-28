import { useRouter } from "expo-router";
import { useState } from "react";
import {
  Image,
  Linking,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native";
import {
  IconChevronRight,
  IconRefresh,
  IconWorld,
} from "tabler-icons-react-native";
import {
  GithubIcon,
  LinkedinIcon,
  TwitterIcon,
} from "@/components/ui/brand-icons";
import { Icon } from "@/components/ui/icon";
import { MediaProgress } from "@/components/ui/media-progress";
import { Text } from "@/components/ui/text";
import { currentVersion } from "@/features/updates/manifest";
import {
  cancelDownload,
  checkForUpdates,
  installUpdate,
  sizeLabel,
  startDownload,
} from "@/features/updates/service";
import { useUpdatesStore } from "@/features/updates/store";
import { PRIMARY } from "@/lib/colors";
import {
  GITHUB_URL,
  LINKEDIN_URL,
  PORTFOLIO_URL,
  TWITTER_URL,
} from "@/lib/constants";

const COBALT_URL = "https://github.com/imputnet/cobalt";
const TABLER_URL = "https://tabler.io/icons";

export default function AboutScreen() {
  const router = useRouter();
  const { version, versionCode } = currentVersion();
  const [checking, setChecking] = useState(false);
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const phase = useUpdatesStore((state) => state.phase);
  const manifest = useUpdatesStore((state) => state.manifest);
  const remoteSize = useUpdatesStore((state) => state.remoteSize);
  const progress = useUpdatesStore((state) => state.progress);
  const speed = useUpdatesStore((state) => state.speed);
  const updateError = useUpdatesStore((state) => state.error);

  const runInstall = async () => {
    setPermissionNeeded(false);
    await installUpdate(() => setPermissionNeeded(true));
  };

  const runUpdateAction = async () => {
    if (checking || phase === "downloading" || phase === "checking") return;
    if (phase === "available" && manifest) {
      void startDownload();
      return;
    }
    if (phase === "ready") {
      await runInstall();
      return;
    }
    setChecking(true);
    try {
      await checkForUpdates(true);
    } finally {
      setChecking(false);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16 }}
      showsVerticalScrollIndicator={false}
    >
      <View className="mb-8 items-center">
        <View className="mb-4 size-20 items-center justify-center rounded-2xl bg-foreground/10">
          <Image
            source={require("@/../assets/images/icon.png")}
            className="h-full w-full rounded-2xl"
            resizeMode="contain"
          />
        </View>
        <Text className="text-2xl font-bold text-foreground">Yoink</Text>
        <Text className="mt-1 text-sm text-muted-foreground">
          Version {version} (build {versionCode})
        </Text>
      </View>

      <Text className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        About the App
      </Text>
      <View className="mb-6 rounded-md border border-border/50 bg-card p-5">
        <Text className="text-sm leading-6 text-muted-foreground">
          Yoink is a personal media downloader for YouTube, Instagram, TikTok,
          Facebook, LinkedIn, X, Reddit, Pinterest and other major sources. It
          supports videos, carousels, photos, and audio with per-download
          preferences, retries, and on-device history.
        </Text>
      </View>

      <Text className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Credits
      </Text>
      <View className="mb-6 gap-2 rounded-md border border-border/50 bg-card p-5">
        <Text className="text-base font-semibold leading-6 text-foreground">
          Cobalt
        </Text>
        <Text className="text-sm leading-6 text-muted-foreground">
          Yoink's optional media resolver is compatible with Cobalt, the
          open-source media resolver. Yoink is not affiliated with Cobalt.
        </Text>
        <TouchableOpacity
          onPress={() => Linking.openURL(COBALT_URL)}
          activeOpacity={0.7}
          accessibilityRole="link"
          accessibilityLabel="Cobalt on GitHub"
          className="self-start py-1"
        >
          <Text className="text-sm font-semibold text-primary">
            github.com/imputnet/cobalt
          </Text>
        </TouchableOpacity>
        <View className="my-1 h-px bg-border/60" />
        <Text className="text-base font-semibold leading-6 text-foreground">
          Tabler Icons
        </Text>
        <Text className="text-sm leading-6 text-muted-foreground">
          Icons across the app are from the open-source Tabler Icons set.
        </Text>
        <TouchableOpacity
          onPress={() => Linking.openURL(TABLER_URL)}
          activeOpacity={0.7}
          accessibilityRole="link"
          accessibilityLabel="Tabler Icons"
          className="self-start py-1"
        >
          <Text className="text-sm font-semibold text-primary">
            tabler.io/icons
          </Text>
        </TouchableOpacity>
      </View>

      <Text className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Made by
      </Text>
      <View className="mb-6 overflow-hidden rounded-md border border-border/50 bg-card">
        <TouchableOpacity
          onPress={() => router.push("/attributions")}
          activeOpacity={0.7}
          accessibilityLabel="Karume Labs"
          className="flex-row items-center justify-between p-5"
        >
          <View className="flex-1 flex-row items-center gap-4">
            <View className="size-11 items-center justify-center">
              <Image
                source={require("@/../assets/credits/karume.png")}
                style={{ width: 36, height: 36 }}
                resizeMode="contain"
              />
            </View>
            <View className="flex-1">
              <Text className="text-base font-semibold leading-6 text-foreground">
                Karume Labs
              </Text>
              <Text className="text-xs leading-[18px] text-muted-foreground">
                About Karume Labs, other projects, and credits at rest
              </Text>
            </View>
          </View>
          <Icon
            as={IconChevronRight}
            size={18}
            className="text-muted-foreground/50"
          />
        </TouchableOpacity>
      </View>

      <Text className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Updates
      </Text>
      <View className="mb-6 overflow-hidden rounded-md border border-border/50 bg-card">
        {/* The same life cycle as the dialog, in one row: what is happening,
            and the one button that moves it on. */}
        <TouchableOpacity
          onPress={() => void runUpdateAction()}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={
            phase === "available" && manifest
              ? `Download version ${manifest.version}`
              : phase === "ready"
                ? "Install update"
                : "Check for updates"
          }
          className="flex-row items-center justify-between p-5"
        >
          <View className="flex-1 flex-row items-center gap-4">
            <View className="size-10 items-center justify-center rounded-md bg-primary/10">
              <Icon as={IconRefresh} className="text-primary" size={20} />
            </View>
            <View className="flex-1">
              <Text className="text-base font-semibold leading-6 text-foreground">
                {checking || phase === "checking"
                  ? "Checking for updates"
                  : phase === "available" && manifest
                    ? updateError
                      ? "Update download failed"
                      : `Version ${manifest.version} is ready`
                    : phase === "downloading"
                      ? "Downloading update"
                      : phase === "ready"
                        ? "Update downloaded"
                        : phase === "error"
                          ? "Could not check for updates"
                          : "Check for updates"}
              </Text>
              <Text className="text-xs leading-[18px] text-muted-foreground">
                {checking || phase === "checking"
                  ? "Asking the update server…"
                  : phase === "downloading"
                    ? "Tap Cancel to stop the download"
                    : updateError
                      ? updateError
                      : phase === "available"
                        ? `${sizeLabel(remoteSize)} · tap to download`
                        : phase === "ready"
                          ? "Tap to install it"
                          : `You are on ${version} (${versionCode}). Yoink checks at each start.`}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {phase === "downloading" && (
          <View className="px-5 pb-4">
            <MediaProgress
              className="mb-3"
              progress={progress}
              state="downloading"
              speed={speed}
              totalBytes={remoteSize}
            />
            <TouchableOpacity
              onPress={cancelDownload}
              className="self-start pt-3"
              accessibilityRole="button"
              accessibilityLabel="Cancel the update download"
            >
              <Text className="text-[13px] font-semibold leading-[18px] text-primary/70">
                Cancel download
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {phase === "available" && manifest?.notes?.length ? (
          <View className="gap-1 px-5 pb-4">
            {manifest.notes.map((note) => (
              <Text
                key={note}
                className="text-[13px] leading-[18px] text-muted-foreground"
              >
                • {note}
              </Text>
            ))}
          </View>
        ) : null}

        {permissionNeeded && (
          <View className="mx-5 mb-4 rounded-md border border-border/60 bg-muted/50 p-3">
            <Text className="text-[13px] leading-[18px] text-foreground">
              App installs are off. Allow "Install unknown apps" for Yoink in
              Android settings, then tap Install now again.
            </Text>
            <TouchableOpacity
              onPress={() => void Linking.openSettings().catch(() => {})}
              className="mt-2 self-start py-1"
              accessibilityRole="button"
            >
              <Text className="text-[13px] font-semibold leading-[18px] text-primary">
                Open device settings
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {(phase === "available" || phase === "ready" || phase === "error") && (
          <View className="flex-row gap-3 px-5 pb-5">
            <TouchableOpacity
              className="min-h-11 flex-1 items-center justify-center rounded-md bg-primary px-4 py-2.5"
              onPress={() => void runUpdateAction()}
              accessibilityRole="button"
            >
              <Text className="text-[15px] font-bold leading-[22px] text-primary-foreground">
                {phase === "available"
                  ? updateError
                    ? "Try download again"
                    : `Download ${sizeLabel(remoteSize)}`
                  : phase === "ready"
                    ? "Install now"
                    : "Try again"}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <Text className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Links
      </Text>
      <View className="overflow-hidden rounded-md border border-border/50 bg-card">
        <TouchableOpacity
          onPress={() => Linking.openURL(PORTFOLIO_URL)}
          activeOpacity={0.7}
          className="flex-row items-center justify-between border-b border-border/10 p-5"
        >
          <View className="flex-row items-center gap-4">
            <View className="size-10 items-center justify-center rounded-md bg-foreground/5">
              <Icon as={IconWorld} className="text-primary" size={20} />
            </View>
            <View>
              <Text className="text-base font-semibold text-foreground">
                Portfolio
              </Text>
              <Text className="text-xs text-muted-foreground">karume.one</Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => Linking.openURL(GITHUB_URL)}
          activeOpacity={0.7}
          className="flex-row items-center justify-between border-b border-border/10 p-5"
        >
          <View className="flex-row items-center gap-4">
            <View className="size-10 items-center justify-center rounded-md bg-foreground/5">
              <GithubIcon color={PRIMARY} size={20} />
            </View>
            <View>
              <Text className="text-base font-semibold text-foreground">
                GitHub
              </Text>
              <Text className="text-xs text-muted-foreground">
                @karume-labs
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => Linking.openURL(LINKEDIN_URL)}
          activeOpacity={0.7}
          className="flex-row items-center justify-between border-b border-border/10 p-5"
        >
          <View className="flex-row items-center gap-4">
            <View className="size-10 items-center justify-center rounded-md bg-foreground/5">
              <LinkedinIcon color={PRIMARY} size={20} />
            </View>
            <View>
              <Text className="text-base font-semibold text-foreground">
                LinkedIn
              </Text>
              <Text className="text-xs text-muted-foreground">
                Daniel Karume
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => Linking.openURL(TWITTER_URL)}
          activeOpacity={0.7}
          className="flex-row items-center justify-between p-5"
        >
          <View className="flex-row items-center gap-4">
            <View className="size-10 items-center justify-center rounded-md bg-foreground/5">
              <TwitterIcon color={PRIMARY} size={20} />
            </View>
            <View>
              <Text className="text-base font-semibold text-foreground">
                Twitter
              </Text>
              <Text className="text-xs text-muted-foreground">@karume_lab</Text>
            </View>
          </View>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}
