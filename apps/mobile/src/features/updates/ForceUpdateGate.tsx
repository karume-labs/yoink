import { useCallback, useEffect, useState } from "react";
import {
  BackHandler,
  Modal,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  IconAlertTriangle,
  IconDownload,
  IconRefresh,
} from "tabler-icons-react-native";
import { Icon } from "@/components/ui/icon";
import { MediaProgress } from "@/components/ui/media-progress";
import { Text } from "@/components/ui/text";
import { BACKGROUND } from "@/lib/colors";
import { currentVersion, versionsBehind } from "./manifest";
import {
  cancelDownload,
  checkForUpdates,
  installUpdate,
  sizeLabel,
  skipLaunchUpdate,
  startDownload,
} from "./service";
import { useUpdatesStore } from "./store";

interface ForceUpdateGateProps {
  /** Never draw the block over the branded splash. */
  splashDone: boolean;
}

interface GateAction {
  label: string;
  primary?: boolean;
  icon?: typeof IconDownload;
  onPress: () => void;
}

// Launch gate for updates. A build that is more than 3 releases behind is
// blocked with no Skip and no back action. A build within 3 releases is asked
// on the splash before the app shows, with an enabled Skip button. The
// download/install lifecycle stays on this screen, the message reads from the
// top, and the main action sits on the right and is bigger than the other one.
const ForceUpdateGate: React.FC<ForceUpdateGateProps> = ({ splashDone }) => {
  const hardBlocked = useUpdatesStore((s) => s.hardBlocked);
  const required = useUpdatesStore((s) => s.required);
  // Latched at launch: an update found later waits for the next app start,
  // so the user is never taken off a screen they are already using.
  const launchBlocked = useUpdatesStore((s) => s.launchBlocked);
  const launchPrompt = useUpdatesStore((s) => s.launchPrompt);
  const manifest = useUpdatesStore((s) => s.manifest);
  const phase = useUpdatesStore((s) => s.phase);
  const progress = useUpdatesStore((s) => s.progress);
  const speed = useUpdatesStore((s) => s.speed);
  const error = useUpdatesStore((s) => s.error);
  const remoteSize = useUpdatesStore((s) => s.remoteSize);
  const apkKey = useUpdatesStore((s) => s.apkKey);
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const blocked = launchBlocked && hardBlocked;
  const show = (blocked || launchPrompt) && splashDone;
  // Only a build within 3 releases may be skipped. A required build or a
  // hard block keeps the app closed until it is updated.
  const forced = blocked || required;
  const skippable = !forced;
  const handleSkip = useCallback(() => {
    skipLaunchUpdate();
  }, []);

  // Hardware back skips a normal launch prompt.
  useEffect(() => {
    if (!show) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (skippable) handleSkip();
        return true;
      },
    );
    return () => subscription.remove();
  }, [show, skippable, handleSkip]);

  useEffect(() => {
    if (phase !== "ready") setPermissionNeeded(false);
  }, [phase]);

  const current = currentVersion();
  const behind = manifest ? versionsBehind(manifest, current) : 0;
  const sizeLine =
    manifest && phase !== "idle" && phase !== "checking"
      ? `${sizeLabel(remoteSize)} download · mobile data may cost you`
      : null;
  const canInstall = Boolean(apkKey && manifest);

  // The main action always sits on the right and takes more width; any second
  // action sits on the left.
  const secondary: GateAction | null = skippable
    ? { label: "Skip", onPress: handleSkip }
    : phase === "available" && canInstall
      ? {
          label: "Check for updates",
          onPress: () => void checkForUpdates(true),
        }
      : phase === "downloading"
        ? { label: "Cancel download", onPress: cancelDownload }
        : null;

  const primary: GateAction | null =
    phase === "available" && canInstall
      ? {
          label: error ? "Try download again" : "Update now",
          primary: true,
          icon: IconDownload,
          onPress: () => void startDownload(),
        }
      : phase === "available" && !canInstall
        ? {
            label: "Check again",
            primary: true,
            onPress: () => void checkForUpdates(true),
          }
        : phase === "downloading"
          ? null
          : phase === "ready"
            ? {
                label: "Install update",
                primary: true,
                onPress: () =>
                  void installUpdate(() => setPermissionNeeded(true)),
              }
            : phase === "checking"
              ? {
                  label: "Check again",
                  primary: true,
                  onPress: () => void checkForUpdates(true),
                }
              : {
                  label: error ? "Try again" : "Check for updates",
                  primary: true,
                  icon: IconRefresh,
                  onPress: () => void checkForUpdates(true),
                };

  const renderAction = (action: GateAction) => (
    <TouchableOpacity
      key={action.label}
      onPress={action.onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      className={`min-h-12 flex-row items-center justify-center gap-2 rounded-md px-4 py-3 ${
        action.primary
          ? "flex-[1.5] bg-primary"
          : "flex-1 border border-border bg-card"
      }`}
    >
      {action.icon ? (
        <Icon
          as={action.icon}
          size={16}
          className={
            action.primary ? "text-primary-foreground" : "text-foreground"
          }
        />
      ) : null}
      <Text
        className={`text-[15px] leading-[22px] font-semibold ${
          action.primary ? "text-primary-foreground" : "text-foreground"
        }`}
      >
        {action.label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <Modal
      visible={show}
      // No fade: the home screen behind must never show for a frame before the
      // gate covers it.
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {
        if (skippable) handleSkip();
      }}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: BACKGROUND }}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: 24,
            paddingTop: 28,
            paddingBottom: 24,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View className="mb-6 flex-row items-center gap-3">
            <View className="size-12 items-center justify-center rounded-md bg-primary/15">
              <Icon
                as={forced ? IconAlertTriangle : IconDownload}
                size={24}
                className="text-primary"
              />
            </View>
            <View className="flex-1">
              <Text className="text-[24px] font-bold leading-[30px] text-foreground">
                {forced ? "Update required" : "Update available"}
              </Text>
              <Text className="text-[13px] leading-[18px] text-muted-foreground">
                {forced
                  ? "Yoink must be updated before you can use it."
                  : `Yoink ${manifest?.version ?? ""} is ready to install.`}
              </Text>
            </View>
          </View>

          <Text className="mb-3 text-[15px] leading-[22px] text-foreground">
            {manifest
              ? forced
                ? `You are on build ${current.versionCode}. It is ${behind} updates behind the newest build (${manifest.versionCode}).`
                : `You are on build ${current.versionCode}. Build ${manifest.versionCode} is available.`
              : "This version of Yoink is too old to use. Connect to the internet and update to continue."}
          </Text>
          <Text className="mb-6 text-[14px] leading-[20px] text-muted-foreground">
            {forced
              ? "Your downloads, history, and settings stay safe. After the update, Yoink opens with everything in place."
              : "Your downloads, history, and settings stay safe. Skip this update to continue on the current build."}
          </Text>

          {phase === "checking" ? (
            <View className="mb-4 flex-row items-center gap-2">
              <Icon as={IconRefresh} size={16} className="text-primary" />
              <Text className="text-[14px] leading-[20px] text-muted-foreground">
                Checking for the newest update…
              </Text>
            </View>
          ) : null}

          {manifest && phase !== "idle" && phase !== "checking" ? (
            <View className="mb-6 gap-3">
              {manifest.notes?.length ? (
                <View className="gap-1">
                  {manifest.notes.map((note) => (
                    <Text
                      key={note}
                      className="text-[14px] leading-[20px] text-muted-foreground"
                    >
                      • {note}
                    </Text>
                  ))}
                </View>
              ) : null}
              {sizeLine ? (
                <Text className="text-[13px] leading-[18px] text-muted-foreground">
                  {sizeLine}
                </Text>
              ) : null}
            </View>
          ) : null}

          {phase === "downloading" ? (
            <MediaProgress
              className="mb-3"
              progress={progress}
              state="downloading"
              speed={speed}
              totalBytes={remoteSize}
              note={
                skippable
                  ? "Keeps going if you close this prompt"
                  : "Keep Yoink open until the download finishes"
              }
            />
          ) : null}
          {phase === "downloading" && skippable ? (
            <TouchableOpacity
              onPress={cancelDownload}
              activeOpacity={0.7}
              accessibilityRole="button"
              className="mb-4 self-start py-1"
            >
              <Text className="text-[13px] font-semibold leading-[18px] text-primary/70">
                Cancel download
              </Text>
            </TouchableOpacity>
          ) : null}

          {error ? (
            <Text className="mb-4 text-[14px] leading-[20px] text-destructive">
              {error}
            </Text>
          ) : null}

          {permissionNeeded ? (
            <View className="mb-4 rounded-md border border-border/60 bg-muted/50 p-3">
              <Text className="text-[14px] leading-[20px] text-foreground">
                App installs are off. Allow "Install unknown apps" for Yoink in
                Android settings, then tap Install update again.
              </Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Pinned action bar: main action on the right and bigger. */}
        {(secondary || primary) && (
          <View className="flex-row gap-3 border-t border-border/40 px-6 pb-4 pt-3">
            {secondary ? renderAction(secondary) : null}
            {primary ? renderAction(primary) : null}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

export default ForceUpdateGate;
