import "../styles/global.css";

import { IBMPlexMono_400Regular } from "@expo-google-fonts/ibm-plex-mono";
import { Inter_400Regular, Inter_500Medium } from "@expo-google-fonts/inter";
import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
} from "@expo-google-fonts/space-grotesk";
import { PortalHost } from "@rn-primitives/portal";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { useFonts } from "expo-font";
import * as Notifications from "expo-notifications";
import { DarkTheme, Stack, ThemeProvider, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BrandSplash } from "@/components/core/BrandSplash";
import { db } from "@/db/client";
import migrations from "@/db/migrations/migrations";
import {
  clearCreditsCache,
  readCredits,
  refreshCredits,
} from "@/features/credits/creditSource";
import { useCreditsStore } from "@/features/credits/creditsStore";
import { BUNDLED_CREDITS } from "@/features/credits/types";
import { openVideoFile } from "@/features/downloads/services/openVideo";
import { processQueue } from "@/features/downloads/services/queue";
import ForceUpdateGate from "@/features/updates/ForceUpdateGate";
import { closeLaunchGate, useUpdatesStore } from "@/features/updates/store";
import UpdateGate from "@/features/updates/UpdateGate";
import {
  BACKGROUND,
  BORDER,
  CARD,
  FOREGROUND,
  NOTIFICATION,
  PRIMARY,
} from "@/lib/colors";
import {
  registerBackgroundTasks,
  runStartupCleanup,
} from "@/services/BackgroundTasks";
import { reconcileNativeDownloads } from "@/services/NativeDownloadSync";
import { syncNativeShareSettings } from "@/services/NativeShareSync";
import { requestNotificationsIfNeeded } from "@/services/Notifications";
import { useDownloadStore } from "@/stores/downloadStore";
import { useOnboardingStore } from "@/stores/onboardingStore";
import { useSettingsStore } from "@/stores/settingsStore";

SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 220 });

// Register the background task. expo-task-manager can fire the background
// handler on cold start before this module registers it; registerTaskAsync is
// idempotent and this never blocks startup.
registerBackgroundTasks().catch(() => {});

const NAV_THEME = {
  ...DarkTheme,
  colors: {
    background: BACKGROUND,
    card: CARD,
    text: FOREGROUND,
    border: BORDER,
    primary: PRIMARY,
    notification: NOTIFICATION,
  },
};

function RouteGuard() {
  const router = useRouter();
  const hasSeenOnboarding = useOnboardingStore(
    (state) => state.hasSeenOnboarding,
  );

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;
        if (data?.failed) {
          router.push("/(tabs)/queue");
          return;
        }
        if (data && typeof data.localUri === "string") {
          const mediaType =
            data.mediaType === "image" ||
            data.mediaType === "audio" ||
            data.mediaType === "video"
              ? data.mediaType
              : undefined;
          openVideoFile(
            data.localUri,
            typeof data.assetId === "string" ? data.assetId : null,
            mediaType,
          );
        }
      },
    );
    return () => subscription.remove();
  }, [router]);

  // Resume any downloads that were queued or waiting for an automatic retry
  // when the app was last closed.
  useEffect(() => {
    const resume = () => {
      void processQueue();
    };
    const unsubscribe = useDownloadStore.persist.onFinishHydration(resume);
    if (useDownloadStore.persist.hasHydrated()) resume();
    return unsubscribe;
  }, []);

  // Not-yet-onboarded users should only ever see the onboarding screen.
  useEffect(() => {
    (async () => {
      // Import native share downloads first, so the retention cleanup that
      // follows applies to them too.
      await reconcileNativeDownloads().catch(() => {});
      runStartupCleanup();
    })();
    if (hasSeenOnboarding) {
      // One-time prompt for users who onboarded before notifications were an
      // onboarding step; new users are asked on step 2 of onboarding.
      requestNotificationsIfNeeded().catch(() => {});
      return;
    }
    if (router.canGoBack()) router.replace("/");
  }, [hasSeenOnboarding, router]);

  // Reconcile native share downloads and purge expired ones whenever the app
  // returns to the foreground, so the Queue/History tabs stay fresh without a
  // full restart and we don't rely solely on the OS background task.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        reconcileNativeDownloads()
          .catch(() => {})
          .then(() => runStartupCleanup())
          .then(() => processQueue());
      }
    });
    return () => subscription.remove();
  }, []);

  return null;
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    SpaceGrotesk: SpaceGrotesk_400Regular,
    SpaceGroteskMedium: SpaceGrotesk_500Medium,
    Inter: Inter_400Regular,
    InterMedium: Inter_500Medium,
    IBMPlexMono: IBMPlexMono_400Regular,
  });

  const { success: migrationSuccess, error: migrationError } = useMigrations(
    db,
    migrations,
  );

  const hasSeenOnboarding = useOnboardingStore(
    (state) => state.hasSeenOnboarding,
  );
  const creditsEnabled = useSettingsStore(
    (state) => state.creditsEnabled ?? true,
  );
  const resolverUrl = useSettingsStore((state) => state.resolverUrl);
  const resolverApiKey = useSettingsStore((state) => state.resolverApiKey);
  const instagramCookie = useSettingsStore((state) => state.instagramCookie);
  const notificationsEnabled = useSettingsStore(
    (state) => state.notificationsEnabled,
  );

  // Keep the headless Android share service in step with the resolver,
  // Instagram and notification settings saved in the app.
  useEffect(() => {
    syncNativeShareSettings({
      resolverUrl,
      resolverApiKey,
      instagramCookie,
      notificationsEnabled,
    });
  }, [resolverUrl, resolverApiKey, instagramCookie, notificationsEnabled]);
  // The branded start overlay takes over from the native splash, then fades
  // into the first screen once the app and the startup update check are ready.
  const [splashHandedOff, setSplashHandedOff] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const startupCheckDone = useUpdatesStore((state) => state.startupCheckDone);
  const launchBlocked = useUpdatesStore((state) => state.launchBlocked);
  const launchPrompt = useUpdatesStore((state) => state.launchPrompt);
  const hardBlocked = useUpdatesStore((state) => state.hardBlocked);
  const pendingLaunchGate = (launchBlocked && hardBlocked) || launchPrompt;
  const bootReady = fontsLoaded && migrationSuccess;
  const handleSplashShown = useCallback(() => {
    SplashScreen.hideAsync()
      .catch(() => {})
      .finally(() => setSplashHandedOff(true));
  }, []);
  const handleSplashDone = useCallback(() => {
    closeLaunchGate();
    setSplashDone(true);
  }, []);

  // Credits: the saved list (or the one in the APK) is in place at once. A
  // refresh runs once, a few seconds after the first screen, and only when the
  // local toggle is on.
  useEffect(() => {
    const { startSession, setList } = useCreditsStore.getState();
    startSession();
    if (!creditsEnabled) {
      // Off: no saved copy is kept, so nothing can show and nothing is fetched.
      // About still shows the list that came with the app.
      clearCreditsCache();
      setList(BUNDLED_CREDITS);
      return;
    }
    setList(readCredits().list);
    let alive = true;
    const timer = setTimeout(async () => {
      if (!alive) return;
      const result = await refreshCredits();
      if (alive) setList(result.list);
    }, 4000);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [creditsEnabled]);

  if (migrationError) {
    console.error("Migration error:", migrationError);
  }

  if (!bootReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <ThemeProvider value={NAV_THEME}>
        <RouteGuard />
        {!pendingLaunchGate ? (
          <Stack>
            <Stack.Protected guard={hasSeenOnboarding}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            </Stack.Protected>
            <Stack.Protected guard={!hasSeenOnboarding}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
            </Stack.Protected>
            <Stack.Screen
              name="attributions"
              options={{ headerShown: false, animation: "slide_from_right" }}
            />
            <Stack.Screen
              name="handle-share"
              options={{ headerShown: false, animation: "none" }}
            />
          </Stack>
        ) : null}
      </ThemeProvider>
      <UpdateGate splashDone={splashDone} />
      <ForceUpdateGate splashDone={splashDone} />
      {!splashDone ? (
        <BrandSplash
          ready={splashHandedOff && bootReady && startupCheckDone}
          skipFade={pendingLaunchGate}
          onShown={handleSplashShown}
          onDone={handleSplashDone}
        />
      ) : null}
      <PortalHost />
    </GestureHandlerRootView>
  );
}
