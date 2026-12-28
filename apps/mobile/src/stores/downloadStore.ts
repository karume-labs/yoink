import { createMMKV } from "react-native-mmkv";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { DownloadJob } from "@/features/downloads/types";
import { normalizePreferences } from "@/features/preferences/types";
import { APP_STORAGE_ID } from "@/lib/constants";

const storage = createMMKV({
  id: `${APP_STORAGE_ID}-downloads`,
});

const zustandStorage = {
  setItem: (name: string, value: string) => {
    return storage.set(name, value);
  },
  getItem: (name: string) => {
    const value = storage.getString(name);
    return value ?? null;
  },
  removeItem: (name: string) => {
    return storage.remove(name);
  },
};

function normalizeJob(raw: Partial<DownloadJob>): DownloadJob {
  const status = raw.status ?? "queued";
  let normalizedStatus = status;
  if (
    status === "extracting" ||
    status === "downloading" ||
    status === "saving"
  ) {
    // The app was killed mid-download; resume this job from the queue.
    normalizedStatus = "queued";
  }
  return {
    id: raw.id ?? "",
    platform: raw.platform ?? "generic",
    sourceUrl: raw.sourceUrl ?? "",
    title: raw.title,
    author: raw.author,
    coverUrl: raw.coverUrl,
    localUri: raw.localUri,
    assetId: raw.assetId,
    mediaType: raw.mediaType,
    status: normalizedStatus,
    progress: normalizedStatus === "queued" ? 0 : (raw.progress ?? 0),
    error: raw.error,
    preferences: normalizePreferences(raw.preferences),
    attempts: raw.attempts ?? 0,
    nextRetryAt: raw.nextRetryAt,
    totalItems: raw.totalItems,
    completedItems: raw.completedItems ?? 0,
    notify: raw.notify ?? true,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

interface DownloadStore {
  jobs: Record<string, DownloadJob>;
  addJob: (job: DownloadJob) => void;
  updateJob: (id: string, updates: Partial<DownloadJob>) => void;
  removeJob: (id: string) => void;
  removeCompleted: () => void;
  removeFailed: () => void;
  clearAll: () => void;
}

export const useDownloadStore = create<DownloadStore>()(
  persist(
    (set) => ({
      jobs: {},
      addJob: (job) =>
        set((state) => ({ jobs: { ...state.jobs, [job.id]: job } })),
      updateJob: (id, updates) =>
        set((state) => {
          const job = state.jobs[id];
          if (!job) return state;
          return { jobs: { ...state.jobs, [id]: { ...job, ...updates } } };
        }),
      removeJob: (id) =>
        set((state) => {
          const { [id]: _, ...rest } = state.jobs;
          return { jobs: rest };
        }),
      removeCompleted: () =>
        set((state) => {
          const rest = Object.fromEntries(
            Object.entries(state.jobs).filter(
              ([_, job]) => job.status !== "complete",
            ),
          );
          return { jobs: rest };
        }),
      removeFailed: () =>
        set((state) => {
          const rest = Object.fromEntries(
            Object.entries(state.jobs).filter(
              ([_, job]) => job.status !== "error",
            ),
          );
          return { jobs: rest };
        }),
      clearAll: () => set({ jobs: {} }),
    }),
    {
      name: "download-storage",
      storage: createJSONStorage(() => zustandStorage),
      version: 1,
      // Version 0 stored the older job shape without preferences/attempts.
      // Keep the jobs and let `merge` normalize the missing fields.
      migrate: (persisted) =>
        persisted as { jobs?: Record<string, Partial<DownloadJob>> },
      // Persist failed and in-flight jobs too. Failed jobs stay visible for
      // retry across launches; in-flight jobs are normalized back to queued
      // when rehydrated so they can resume.
      partialize: (state) => ({ jobs: state.jobs }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as {
          jobs?: Record<string, Partial<DownloadJob>>;
        };
        const jobs: Record<string, DownloadJob> = {};
        for (const [id, raw] of Object.entries(saved.jobs ?? {})) {
          if (!raw) continue;
          const normalized = normalizeJob({ ...raw, id: raw.id ?? id });
          if (normalized.id && normalized.sourceUrl) {
            jobs[normalized.id] = normalized;
          }
        }
        return { ...current, jobs };
      },
    },
  ),
);
