import { File, Paths } from "expo-file-system";
import type { AppSettings } from "@/stores/settingsStore";

const NATIVE_SHARE_SETTINGS_FILE = "native-share-settings.json";
const DEFAULT_RESOLVER_URL = "https://api.cobalt.tools/";

export type NativeShareSettings = Pick<
  AppSettings,
  "resolverUrl" | "resolverApiKey" | "instagramCookie" | "notificationsEnabled"
>;

/**
 * Mirrors the settings the headless share service needs into a plain JSON
 * file next to `native-downloads.json`. The native service cannot read MMKV,
 * so it reads this small snapshot when it runs.
 */
export function syncNativeShareSettings(settings: NativeShareSettings): void {
  try {
    const file = new File(Paths.document, NATIVE_SHARE_SETTINGS_FILE);
    file.write(
      JSON.stringify({
        resolverUrl: settings.resolverUrl.trim() || DEFAULT_RESOLVER_URL,
        resolverApiKey: settings.resolverApiKey.trim(),
        instagramCookie: settings.instagramCookie.trim(),
        notificationsEnabled: settings.notificationsEnabled !== false,
      }),
    );
  } catch (error) {
    console.warn("Could not write native share settings:", error);
  }
}
