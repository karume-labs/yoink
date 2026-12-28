import { nanoid } from "nanoid/non-secure";
import { downloadMediaItem } from "@/features/downloads/services/downloader";
import {
  noMediaMessage,
  selectMediaItems,
} from "@/features/downloads/services/selection";
import type { DownloadJob } from "@/features/downloads/types";
import {
  cacheExtraction,
  detectPlatform,
  extractMedia,
  normalizeSourceUrl,
  takeCachedExtraction,
} from "@/features/extractor/router";
import type {
  ExtractOptions,
  ExtractResult,
  MediaItem,
  Platform,
} from "@/features/extractor/types";
import { platformLabel } from "@/features/extractor/types";
import { extensionFromUrl } from "@/features/extractor/utils";
import { insertDownload } from "@/features/history/services/queries";
import {
  type DownloadPreferences,
  normalizePreferences,
} from "@/features/preferences/types";
import {
  showDownloadComplete,
  showDownloadFailed,
} from "@/services/Notifications";
import { useDownloadStore } from "@/stores/downloadStore";
import { getSettings } from "@/stores/settingsStore";

function jobLabel(job: DownloadJob): string {
  const source = job.author || job.title || "Your media";
  return `${source} (${platformLabel(job.platform)})`;
}

let isProcessing = false;
let rescanRequested = false;
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

function optionsFromPreferences(prefs: DownloadPreferences): ExtractOptions {
  return {
    mediaType: prefs.mediaType,
    videoQuality: prefs.videoQuality,
    audioFormat: prefs.audioFormat,
    includeAudio: prefs.includeAudio,
  };
}

function safeFilePart(value: string | undefined): string {
  const cleaned = (value ?? "")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return cleaned || "yoink";
}

function resolveExtension(item: MediaItem): string {
  const candidate = (
    item.extension ??
    extensionFromUrl(item.url) ??
    ""
  ).toLowerCase();
  if (candidate) return candidate;
  if (item.kind === "image") return "jpg";
  if (item.kind === "audio") return "m4a";
  return "mp4";
}

function clearRetryTimer(jobId: string): void {
  const existing = retryTimers.get(jobId);
  if (existing) {
    clearTimeout(existing);
    retryTimers.delete(jobId);
  }
}

function scheduleRetryTimer(job: DownloadJob): void {
  if (job.status !== "retrying") return;
  if (retryTimers.has(job.id)) return;
  const delay = Math.max(0, (job.nextRetryAt ?? Date.now()) - Date.now());
  const timer = setTimeout(() => {
    retryTimers.delete(job.id);
    void processQueue();
  }, delay);
  retryTimers.set(job.id, timer);
}

export async function processQueue(): Promise<void> {
  if (isProcessing) {
    // A job can be added while the loop is between passes. Ask the running
    // loop for one more scan instead of depending on timing.
    rescanRequested = true;
    return;
  }
  isProcessing = true;

  try {
    do {
      rescanRequested = false;
      while (true) {
        const store = useDownloadStore.getState();
        const now = Date.now();
        const jobs = Object.values(store.jobs).sort(
          (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0),
        );
        const nextJob = jobs.find(
          (job) =>
            job.status === "queued" ||
            (job.status === "retrying" &&
              (!job.nextRetryAt || job.nextRetryAt <= now)),
        );

        if (!nextJob) {
          for (const job of jobs) {
            if (job.status === "retrying") scheduleRetryTimer(job);
          }
          break;
        }

        const current = useDownloadStore.getState().jobs[nextJob.id];
        if (!current) continue;
        await processJob(nextJob.id);
      }
    } while (rescanRequested);
  } finally {
    isProcessing = false;
  }
}

function handleJobFailure(jobId: string, error: unknown): void {
  const store = useDownloadStore.getState();
  const job = store.jobs[jobId];
  if (!job) return;

  const settings = getSettings();
  const message =
    error instanceof Error && error.message
      ? error.message
      : "Unknown error during download";
  const attempts = (job.attempts ?? 0) + 1;
  const maxRetries = settings.autoRetry
    ? Math.max(0, Math.min(10, settings.maxRetries))
    : 0;
  const now = Date.now();

  if (attempts <= maxRetries) {
    const delay = Math.min(1500 * 2 ** (attempts - 1), 10_000);
    store.updateJob(jobId, {
      status: "retrying",
      attempts,
      error: message,
      nextRetryAt: now + delay,
      updatedAt: now,
    });
  } else {
    store.updateJob(jobId, {
      status: "error",
      attempts,
      error: message,
      nextRetryAt: undefined,
      updatedAt: now,
    });
    if (job.notify !== false && settings.notificationsEnabled) {
      void showDownloadFailed(jobId, message);
    }
  }
}

async function processJob(jobId: string): Promise<void> {
  const store = useDownloadStore.getState();
  const startingJob = store.jobs[jobId];
  if (!startingJob) return;

  const prefs = normalizePreferences(startingJob.preferences);
  const settings = getSettings();
  const sourceUrl = normalizeSourceUrl(startingJob.sourceUrl);

  store.updateJob(jobId, {
    status: "extracting",
    progress: 0,
    error: undefined,
    nextRetryAt: undefined,
    preferences: prefs,
    updatedAt: Date.now(),
  });

  try {
    const cached = takeCachedExtraction(sourceUrl, prefs);
    const extraction: ExtractResult =
      cached ?? (await extractMedia(sourceUrl, optionsFromPreferences(prefs)));

    if (!useDownloadStore.getState().jobs[jobId]) return;

    store.updateJob(jobId, {
      platform: extraction.platform,
      title: extraction.title,
      author: extraction.author,
      coverUrl: extraction.coverUrl,
      updatedAt: Date.now(),
    });

    const items = selectMediaItems(extraction, prefs);
    if (items.length === 0) {
      throw new Error(noMediaMessage(prefs));
    }

    const completedBefore = Math.min(
      startingJob.completedItems ?? 0,
      items.length,
    );

    let lastSaved: { localUri: string; assetId: string } | undefined;

    if (completedBefore >= items.length) {
      // Everything was already saved before an interrupted cleanup.
      store.removeJob(jobId);
      return;
    }

    const timestamp = Date.now();
    const authorPart = safeFilePart(
      extraction.author ?? extraction.title ?? "unknown",
    );
    const cookies = extraction.cookies;

    store.updateJob(jobId, {
      totalItems: items.length,
      completedItems: completedBefore,
      progress: completedBefore / items.length,
      updatedAt: Date.now(),
    });

    for (let index = completedBefore; index < items.length; index++) {
      if (!useDownloadStore.getState().jobs[jobId]) return;

      const item = items[index];
      const extension = resolveExtension(item);
      const suffix =
        items.length > 1 ? `-${String(index + 1).padStart(2, "0")}` : "";
      const filename = `${extraction.platform}-${authorPart}-${timestamp}${suffix}.${extension}`;

      store.updateJob(jobId, {
        status: "downloading",
        progress: index / items.length,
        updatedAt: Date.now(),
      });

      const saved = await downloadMediaItem({
        item,
        filename,
        platform: extraction.platform,
        cookies,
        onProgress: (itemProgress) => {
          if (!useDownloadStore.getState().jobs[jobId]) return;
          useDownloadStore.getState().updateJob(jobId, {
            progress: (index + itemProgress) / items.length,
          });
        },
        onPhase: (phase) => {
          if (!useDownloadStore.getState().jobs[jobId]) return;
          useDownloadStore.getState().updateJob(jobId, {
            status: phase === "saving" ? "saving" : "downloading",
          });
        },
      });

      lastSaved = { localUri: saved.localUri, assetId: saved.assetId };

      try {
        await insertDownload({
          platform: extraction.platform,
          sourceUrl,
          videoUrl: item.url,
          mediaType: item.kind,
          title: item.title ?? extraction.title,
          author: extraction.author,
          caption: extraction.caption,
          coverUrl: item.thumbnailUrl ?? extraction.coverUrl,
          localUri: saved.localUri,
          assetId: saved.assetId,
          fileSize: saved.fileSize,
        });
      } catch (historyError) {
        console.error("Failed to persist download to history:", historyError);
      }

      if (!useDownloadStore.getState().jobs[jobId]) return;

      useDownloadStore.getState().updateJob(jobId, {
        completedItems: index + 1,
        progress: (index + 1) / items.length,
        localUri: saved.localUri,
        assetId: saved.assetId,
        mediaType: items.length === 1 ? item.kind : undefined,
        updatedAt: Date.now(),
      });
    }

    const finalJob = useDownloadStore.getState().jobs[jobId] ?? startingJob;
    const label = jobLabel({
      ...finalJob,
      platform: extraction.platform,
      author: extraction.author,
      title: extraction.title,
    });
    const itemLabel =
      items.length > 1 ? `${label} (${items.length} items)` : label;

    if (finalJob.notify !== false && settings.notificationsEnabled) {
      void showDownloadComplete(
        jobId,
        itemLabel,
        lastSaved?.localUri,
        lastSaved?.assetId,
        items.length === 1 ? items[0]?.kind : undefined,
      );
    }

    // The download is safely in the gallery and history, so drop it from the
    // queue - the Queue tab tracks in-flight and failed work.
    useDownloadStore.getState().removeJob(jobId);
  } catch (error) {
    handleJobFailure(jobId, error);
  }
}

export function enqueueDownload(
  inputUrl: string,
  options?: {
    preferences?: Partial<DownloadPreferences>;
    notify?: boolean;
    prefetched?: ExtractResult;
  },
): string {
  const id = nanoid();
  const sourceUrl = normalizeSourceUrl(inputUrl);
  const preferences = normalizePreferences(options?.preferences);
  const now = Date.now();

  if (options?.prefetched) {
    cacheExtraction(sourceUrl, preferences, options.prefetched);
  }

  const detected = detectPlatform(sourceUrl);
  const platform: Platform = detected ?? "generic";

  const job: DownloadJob = {
    id,
    platform,
    sourceUrl,
    status: "queued",
    progress: 0,
    preferences,
    attempts: 0,
    completedItems: 0,
    notify: options?.notify ?? true,
    createdAt: now,
    updatedAt: now,
  };

  useDownloadStore.getState().addJob(job);
  void processQueue();
  return id;
}

export function retryJob(jobId: string): void {
  const job = useDownloadStore.getState().jobs[jobId];
  if (!job) return;
  clearRetryTimer(jobId);
  const isComplete = job.status === "complete";
  const total = job.totalItems ?? 0;
  const completed = isComplete ? 0 : (job.completedItems ?? 0);
  const progress = total > 0 ? completed / total : 0;
  useDownloadStore.getState().updateJob(jobId, {
    status: "queued",
    attempts: 0,
    error: undefined,
    nextRetryAt: undefined,
    progress,
    completedItems: completed,
    // A completed job's saved file may have been removed from the gallery, so
    // start over instead of reusing its old local/asset pointers.
    ...(isComplete
      ? { localUri: undefined, assetId: undefined, mediaType: undefined }
      : {}),
    updatedAt: Date.now(),
  });
  void processQueue();
}

export function retryAllFailed(): void {
  const store = useDownloadStore.getState();
  const failed = Object.values(store.jobs).filter(
    (job) => job.status === "error",
  );
  for (const job of failed) {
    clearRetryTimer(job.id);
    const total = job.totalItems ?? 0;
    const completed = job.completedItems ?? 0;
    store.updateJob(job.id, {
      status: "queued",
      attempts: 0,
      error: undefined,
      nextRetryAt: undefined,
      progress: total > 0 ? completed / total : 0,
      updatedAt: Date.now(),
    });
  }
  if (failed.length > 0) void processQueue();
}

export function removeJob(jobId: string): void {
  clearRetryTimer(jobId);
  useDownloadStore.getState().removeJob(jobId);
}
