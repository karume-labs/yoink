import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  DEFAULT_DOWNLOAD_PREFERENCES,
  type DownloadPreferences,
  normalizePreferences,
} from "@/features/preferences/types";
import { zustandStorage } from "@/features/shared/store/storage";

export const DEFAULT_RESOLVER_URL = "https://api.cobalt.tools/";

export interface AppSettings {
  /** When true, show the preferences bottom sheet after reading a link. */
  askBeforeDownload: boolean;
  defaultPreferences: DownloadPreferences;
  /** Automatically re-queue failed downloads. */
  autoRetry: boolean;
  maxRetries: number;
  /** Suggest a link found on the clipboard when the home screen opens. */
  clipboardSuggestions: boolean;
  /** Show completion/failure notifications. */
  notificationsEnabled: boolean;
  /** Cobalt-compatible resolver used for sites that can't be extracted locally. */
  resolverUrl: string;
  resolverApiKey: string;
  /** Instagram sessionid cookie for stories / private posts. */
  instagramCookie: string;
  /** Show quiet cards for the developer's other projects at rest moments. */
  creditsEnabled: boolean;
}

interface SettingsStore extends AppSettings {
  updateSettings: (updates: Partial<AppSettings>) => void;
  updateDefaultPreferences: (prefs: Partial<DownloadPreferences>) => void;
  resetSettings: () => void;
}

const DEFAULTS: AppSettings = {
  askBeforeDownload: true,
  defaultPreferences: { ...DEFAULT_DOWNLOAD_PREFERENCES },
  autoRetry: true,
  maxRetries: 3,
  clipboardSuggestions: true,
  notificationsEnabled: true,
  resolverUrl: DEFAULT_RESOLVER_URL,
  resolverApiKey: "",
  instagramCookie: "",
  creditsEnabled: true,
};

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      updateSettings: (updates) =>
        set((state) => ({
          ...state,
          ...updates,
          defaultPreferences: updates.defaultPreferences
            ? normalizePreferences(updates.defaultPreferences)
            : state.defaultPreferences,
        })),
      updateDefaultPreferences: (prefs) =>
        set((state) => ({
          ...state,
          defaultPreferences: normalizePreferences({
            ...state.defaultPreferences,
            ...prefs,
          }),
        })),
      resetSettings: () => set({ ...DEFAULTS }),
    }),
    {
      name: "settings-storage",
      storage: createJSONStorage(() => zustandStorage),
      version: 1,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<SettingsStore>;
        return {
          ...current,
          ...saved,
          defaultPreferences: normalizePreferences(saved.defaultPreferences),
          resolverUrl: saved.resolverUrl?.trim() || DEFAULTS.resolverUrl,
          maxRetries:
            typeof saved.maxRetries === "number" ? saved.maxRetries : 3,
          creditsEnabled: saved.creditsEnabled !== false,
        };
      },
    },
  ),
);

export function getSettings(): AppSettings {
  return useSettingsStore.getState();
}
