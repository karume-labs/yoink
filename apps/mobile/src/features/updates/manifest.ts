import Constants from "expo-constants";
import type { ApkFile, ApkKey, AppVersion, UpdateManifest } from "./types";

// Where the published update file lives. The release script writes
// `updates/android.json` and uploads it with the APK. A dev build can point it
// at a local server with EXPO_PUBLIC_UPDATE_MANIFEST_URL.
export const UPDATE_MANIFEST_URL =
  process.env.EXPO_PUBLIC_UPDATE_MANIFEST_URL ??
  "https://yoink.karume.one/updates/android.json";

// The release workflow commits the same manifest to the repository, so the
// updater still works while the site domain is being moved or is offline.
export const UPDATE_MANIFEST_FALLBACK_URL =
  process.env.EXPO_PUBLIC_UPDATE_MANIFEST_FALLBACK_URL ??
  "https://raw.githubusercontent.com/karume-labs/yoink/main/apps/www/public/updates/android.json";

const FETCH_TIMEOUT_MS = 10_000;

/** The version in the running app, from its own embedded config. */
export const currentVersion = (): AppVersion => {
  const config = Constants.expoConfig;
  const fromConfig = config?.android?.versionCode;
  const fromNative = Number(Constants.nativeBuildVersion);
  const versionCode =
    typeof fromConfig === "number"
      ? fromConfig
      : Number.isFinite(fromNative)
        ? fromNative
        : 0;
  return {
    version: config?.version ?? Constants.nativeAppVersion ?? "0.0.0",
    versionCode,
  };
};

async function fetchManifestFrom(url: string): Promise<UpdateManifest> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const separator = url.includes("?") ? "&" : "?";
    let response: Response;
    try {
      response = await fetch(`${url}${separator}t=${Date.now()}`, {
        headers: { "cache-control": "no-cache" },
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error("The update server took too long to answer.");
      }
      throw new Error(
        "Could not reach the update server. Check your connection and try again.",
      );
    }
    if (!response.ok)
      throw new Error(`The update server answered ${response.status}.`);
    const data = (await response.json()) as UpdateManifest;
    if (typeof data?.versionCode !== "number" || !data.apks) {
      throw new Error("The update file is not in the right shape.");
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Reads the update file. Throws with a short reason on a bad answer. */
export const fetchUpdateManifest = async (): Promise<UpdateManifest> => {
  try {
    return await fetchManifestFrom(UPDATE_MANIFEST_URL);
  } catch (primaryError) {
    if (
      !UPDATE_MANIFEST_FALLBACK_URL ||
      UPDATE_MANIFEST_FALLBACK_URL === UPDATE_MANIFEST_URL
    ) {
      throw primaryError;
    }
    try {
      return await fetchManifestFrom(UPDATE_MANIFEST_FALLBACK_URL);
    } catch {
      // The site is the source of truth; report its failure if both fail.
      throw primaryError;
    }
  }
};

/**
 * The APK that fits this phone. The phone lists its own CPU types in order of
 * preference, so the first match wins. A universal file is the fallback.
 */
// expo-device is loaded on first use: an older dev build has no such native
// module, and the app must still start there.
const cpuArchitectures = (): string[] => {
  try {
    const device = require("expo-device") as typeof import("expo-device");
    return (device.supportedCpuArchitectures ?? []) as string[];
  } catch {
    return [];
  }
};

export const apkForDevice = (
  manifest: UpdateManifest,
): { key: ApkKey; apk: ApkFile } | null => {
  const supported = cpuArchitectures();
  for (const abi of supported) {
    const key = abi as ApkKey;
    const apk = manifest.apks[key];
    if (apk) return { key, apk };
  }
  const universal = manifest.apks.universal;
  if (universal) return { key: "universal", apk: universal };
  // No match and no universal file: take whatever the file offers, so a
  // half-published release still reaches people.
  for (const key of Object.keys(manifest.apks) as ApkKey[]) {
    const apk = manifest.apks[key];
    if (apk) return { key, apk };
  }
  return null;
};

/** True when the published build is newer than the one running. */
export const isNewer = (
  manifest: UpdateManifest,
  current: AppVersion,
): boolean => manifest.versionCode > current.versionCode;

/** True when the app must not be used before the update is installed. */
export const isRequired = (
  manifest: UpdateManifest,
  current: AppVersion,
): boolean =>
  typeof manifest.minimumVersionCode === "number" &&
  current.versionCode < manifest.minimumVersionCode;

// A build that is more than this many release builds behind must be updated
// before the app can be used at all.
export const MAX_VERSIONS_BEHIND = 3;

export const versionsBehind = (
  manifest: UpdateManifest,
  current: AppVersion,
): number => Math.max(0, manifest.versionCode - current.versionCode);

/** True when the installed build is more than 3 releases behind. */
export const isTooFarBehind = (
  manifest: UpdateManifest,
  current: AppVersion,
): boolean =>
  manifest.versionCode > current.versionCode &&
  versionsBehind(manifest, current) > MAX_VERSIONS_BEHIND;

/** "38.4 MB" for the dialog, so the size is known before the download. */
export const formatSize = (bytes: number): string => {
  if (bytes <= 0) return "unknown size";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
