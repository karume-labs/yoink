import { DownloadRate } from "@/lib/downloadRate";
import { etaSeconds, formatEta } from "@/lib/format";
import {
  clearResumeRecord,
  clearUpdateFiles,
  type DownloadCancelToken,
  downloadApk,
  updateFilePath,
} from "./downloader";
import { runInstaller } from "./installer";
import { nextLaunchBlocked, nextLaunchPrompt } from "./launchBlock";
import {
  apkForDevice,
  currentVersion,
  fetchUpdateManifest,
  formatSize,
  isNewer,
  isRequired,
  isTooFarBehind,
} from "./manifest";
import {
  clearUpdateDownloadNotice,
  updateDownloadNotice,
} from "./progressNotification";
import {
  forgetHardBlock,
  isLaunchGateOpen,
  isSnoozed,
  markChecked,
  rememberHardBlock,
  setUpdatesState,
  shouldCheckNow,
  skipVersion,
  useUpdatesStore,
  wasSkipped,
} from "./store";

// One place for the whole update run: ask, offer, download, install. The dialog
// and the About row both call these, so the two paths cannot drift.

// A download in flight. Cancel flags it, aborts the HTTP request, and the
// partial file is removed.
let cancelToken: DownloadCancelToken | null = null;
// The one running download promise, so leaving and opening the screen again
// joins it instead of starting a second download from zero.
let activeDownload: Promise<void> | null = null;

// True after the Android installer was opened. The sheet then knows that a
// return to the app means the install step is over.
let installerOpened = false;

/** Reads and clears the "installer was opened" mark. */
export const takeInstallerOpened = (): boolean => {
  if (!installerOpened) return false;
  installerOpened = false;
  return true;
};

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message
    ? error.message
    : "The update could not be done. Try again later.";

/**
 * Reads the update file. At startup this is quiet: a failure leaves the app
 * alone. From Settings (`force`) the reason is shown.
 */
export const checkForUpdates = async (
  force = false,
  allowPrompt = true,
): Promise<void> => {
  // Releases the splash hold, whatever the result of the check.
  const finishStartupCheck = () => {
    if (!useUpdatesStore.getState().startupCheckDone) {
      setUpdatesState({ startupCheckDone: true });
    }
  };
  // Only the launch check (which may prompt the user under the splash) runs at
  // every start. Background and foreground checks keep the 6-hour interval.
  const startupCheck =
    !useUpdatesStore.getState().startupCheckDone && allowPrompt;
  if (!force && !startupCheck && !shouldCheckNow()) {
    finishStartupCheck();
    return;
  }
  const { phase } = useUpdatesStore.getState();
  if (phase === "downloading" || phase === "ready") {
    finishStartupCheck();
    return;
  }
  setUpdatesState({ phase: "checking", error: null });
  let finished = false;
  const markDone = () => {
    if (finished) return;
    finished = true;
    finishStartupCheck();
  };
  try {
    const manifest = await fetchUpdateManifest();
    markChecked();
    const current = currentVersion();
    if (!isNewer(manifest, current)) {
      // The running build is no longer behind (for example after installing
      // the update). Drop any saved hard block.
      forgetHardBlock();
      setUpdatesState({
        phase: "idle",
        manifest: null,
        apkKey: null,
        remoteSize: 0,
        error: null,
        required: false,
        hardBlocked: false,
        launchBlocked: false,
        launchPrompt: false,
        hardBlockManifest: null,
        visible: force,
      });
      markDone();
      return;
    }
    const pick = apkForDevice(manifest);
    if (!pick) throw new Error("The update file has no file for this phone.");
    const hardBlocked = isTooFarBehind(manifest, current);
    const required = isRequired(manifest, current) || hardBlocked;
    if (hardBlocked) {
      rememberHardBlock(manifest);
    } else {
      forgetHardBlock();
    }
    const quiet =
      !required && (isSnoozed() || wasSkipped(manifest.versionCode));
    const launchPrompt = nextLaunchPrompt({
      promptable: !hardBlocked && !quiet,
      wasLaunchPrompt: useUpdatesStore.getState().launchPrompt,
      startupCheck,
      gateOpen: isLaunchGateOpen(),
    });
    setUpdatesState({
      phase: "available",
      manifest,
      apkKey: pick.key,
      remoteSize: pick.apk.size,
      progress: 0,
      speed: 0,
      error: null,
      required,
      hardBlocked,
      // A block found by the startup check opens the gate as soon as the
      // splash ends. A block found by a later check waits for the next start
      // (it is saved as hardBlockManifest).
      launchBlocked: nextLaunchBlocked({
        hardBlocked,
        wasLaunchBlocked: useUpdatesStore.getState().launchBlocked,
        startupCheck,
        gateOpen: isLaunchGateOpen(),
      }),
      launchPrompt,
      hardBlockManifest: hardBlocked ? manifest : null,
      downloadedPath: null,
      // At launch the full-screen gate asks, so the sheet stays hidden. A hard
      // block also owns the whole screen. A quiet foreground check never opens
      // the sheet over the running app.
      visible:
        allowPrompt && !hardBlocked && !launchPrompt && (!quiet || force),
    });
    markDone();
  } catch (error) {
    // Keep a saved hard block active: being offline must not unlock the app.
    const current = useUpdatesStore.getState();
    setUpdatesState({
      phase: "error",
      error: messageOf(error),
      visible: allowPrompt && force && !current.hardBlocked,
    });
    markDone();
  }
};

/** Skips the update offered under the splash and continues into the app. */
export const skipLaunchUpdate = (): void => {
  const state = useUpdatesStore.getState();
  if (state.hardBlocked || state.required) return;
  if (state.manifest) skipVersion(state.manifest.versionCode);
  setUpdatesState({ launchPrompt: false, visible: false });
  // A finished download is not kept for a version the user skipped.
  if (state.phase === "ready") void discardDownload();
};

export const startDownload = (): Promise<void> => {
  if (activeDownload) {
    if (cancelToken?.cancelled) {
      // Let the aborted run finish cleaning up before starting the new file,
      // so its delete cannot remove the next download.
      return activeDownload.then(() => startDownload());
    }
    return activeDownload;
  }
  const run = (async () => {
    const { manifest, apkKey } = useUpdatesStore.getState();
    if (!manifest || !apkKey) return;
    const apk = manifest.apks[apkKey];
    if (!apk) return;
    const path = updateFilePath(manifest.versionCode, apkKey);
    const token: DownloadCancelToken = { cancelled: false };
    cancelToken = token;
    setUpdatesState({
      phase: "downloading",
      error: null,
      progress: 0,
      speed: 0,
    });
    let lastNotice = 0;
    const rate = new DownloadRate();
    try {
      const uri = await downloadApk(
        apk.url,
        path,
        (fraction, written, total) => {
          if (token.cancelled) return;
          const clamped = Math.min(1, Math.max(0, fraction));
          const now = Date.now();
          const speed = rate.observe(written, now);
          setUpdatesState({ progress: clamped, speed });
          // Status bar progress while Yoink is in the background, at most four
          // updates a second.
          if (now - lastNotice > 250) {
            lastNotice = now;
            const totalBytes = total || apk.size;
            const eta = etaSeconds(clamped, totalBytes, speed);
            const etaText = eta != null ? formatEta(eta) : "";
            void updateDownloadNotice(
              clamped * 100,
              manifest.version,
              `${formatSize(written)} of ${formatSize(totalBytes)}${etaText ? ` · ${etaText}` : ""}`,
            );
          }
        },
        token,
      );
      void clearUpdateDownloadNotice();
      if (token.cancelled) {
        await clearUpdateFiles();
        return;
      }
      // A download that ran while the sheet was closed brings the sheet back:
      // the update is ready, so the app says so. For a hard block the
      // full-screen gate shows the install step instead.
      setUpdatesState({
        phase: "ready",
        downloadedPath: uri,
        progress: 1,
        speed: 0,
        visible: true,
      });
    } catch (error) {
      void clearUpdateDownloadNotice();
      // Cancel already reset the store; a new download may even be starting.
      if (!token.cancelled) {
        setUpdatesState({
          phase: "available",
          error: messageOf(error),
          speed: 0,
        });
      }
    } finally {
      if (cancelToken === token) cancelToken = null;
      activeDownload = null;
    }
  })();
  activeDownload = run;
  return run;
};

export const cancelDownload = (): void => {
  const token = cancelToken;
  if (token) {
    token.cancelled = true;
    token.cancel?.();
  }
  void clearUpdateDownloadNotice();
  void clearResumeRecord();
  setUpdatesState({
    phase: "available",
    progress: 0,
    speed: 0,
    error: null,
  });
};

/** Opens the Android installer on the file. */
export const installUpdate = async (onPermissionNeeded: () => void) => {
  const { downloadedPath } = useUpdatesStore.getState();
  if (!downloadedPath) return;
  try {
    installerOpened = true;
    await runInstaller(downloadedPath);
  } catch {
    installerOpened = false;
    // The usual cause is the missing "install unknown apps" right: Android
    // refuses to open the installer for this app until the user allows it.
    onPermissionNeeded();
  }
};

/** Removes the downloaded file once the dialog is closed for good. */
export const discardDownload = async (): Promise<void> => {
  setUpdatesState({
    downloadedPath: null,
    progress: 0,
    speed: 0,
    phase: "idle",
  });
  await clearUpdateFiles();
};

export const sizeLabel = (bytes: number): string => formatSize(bytes);
