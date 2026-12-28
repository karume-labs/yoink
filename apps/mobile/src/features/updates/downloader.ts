import {
  cacheDirectory,
  createDownloadResumable,
  deleteAsync,
  getContentUriAsync,
  makeDirectoryAsync,
} from "expo-file-system/legacy";
import { storage } from "@/features/shared/store/storage";

// Updates land in the cache folder: Android may clear it, and the app never
// keeps an OTA file after the install.
const UPDATE_DIR = `${cacheDirectory ?? ""}updates/`;

export const updateFilePath = (versionCode: number, key: string): string =>
  `${UPDATE_DIR}yoink-${versionCode}-${key}.apk`;

export const clearUpdateFiles = async (): Promise<void> => {
  await deleteAsync(UPDATE_DIR, { idempotent: true }).catch(() => {});
};

// A download that was cut off (app closed, screen left, network drop) keeps
// its partial file and its resume data, so the next start picks it up instead
// of downloading the whole APK again.
const RESUME_KEY = "yoink.update.resume";

interface ResumeRecord {
  path: string;
  resumeData: string;
  written: number;
  total: number;
}

const readResume = (path: string): ResumeRecord | null => {
  try {
    const raw = storage.getString(RESUME_KEY);
    if (!raw) return null;
    const record = JSON.parse(raw) as ResumeRecord;
    return record.path === path ? record : null;
  } catch {
    return null;
  }
};

const saveResume = (record: ResumeRecord): void => {
  try {
    storage.set(RESUME_KEY, JSON.stringify(record));
  } catch {
    // Storage full or unavailable: the next try simply starts clean.
  }
};

export const clearResumeRecord = (): void => {
  try {
    storage.remove(RESUME_KEY);
  } catch {
    // Nothing to clear.
  }
};

export interface DownloadCancelToken {
  cancelled: boolean;
  /** Aborts the active HTTP download, when one has started. */
  cancel?: () => void;
}

const cancelledError = () => new Error("The download was cancelled.");

/**
 * Downloads the APK and reports progress from 0 to 1. A resumed download
 * starts from the saved byte count; a cancelled download aborts the active
 * request and leaves no partial file, so Cancel really stops it.
 */
export const downloadApk = async (
  url: string,
  path: string,
  onProgress: (fraction: number, written: number, total: number) => void,
  signal?: DownloadCancelToken,
): Promise<string> => {
  if (signal?.cancelled) {
    clearResumeRecord();
    throw cancelledError();
  }
  await makeDirectoryAsync(UPDATE_DIR, { intermediates: true }).catch(() => {});
  if (signal?.cancelled) {
    clearResumeRecord();
    throw cancelledError();
  }
  const saved = readResume(path);
  // Resume data from Android may count bytes from the start of the file or
  // only from this run. Start by assuming the earlier bytes are extra, then
  // drop the offset if the callback reports a larger total.
  let offset = saved?.written ?? 0;
  let firstTick = true;
  let written = offset;
  let total = saved?.total ?? 0;
  if (written > 0 && total > 0) onProgress(written / total, written, total);
  const resumable = createDownloadResumable(
    url,
    path,
    {},
    (progress) => {
      total = progress.totalBytesExpectedToWrite;
      if (firstTick) {
        firstTick = false;
        if (progress.totalBytesWritten >= offset) offset = 0;
      }
      written = Math.min(
        total > 0 ? total : Number.MAX_SAFE_INTEGER,
        offset + progress.totalBytesWritten,
      );
      if (total > 0) onProgress(written / total, written, total);
    },
    saved?.resumeData,
  );
  if (signal) {
    signal.cancel = () => {
      void resumable.cancelAsync().catch(() => {});
    };
  }
  if (signal?.cancelled) {
    signal.cancel?.();
    await deleteAsync(path, { idempotent: true }).catch(() => {});
    clearResumeRecord();
    throw cancelledError();
  }
  const clearCancel = () => {
    if (signal) signal.cancel = undefined;
  };
  try {
    const result = await resumable.downloadAsync();
    if (signal?.cancelled) {
      await deleteAsync(path, { idempotent: true }).catch(() => {});
      clearResumeRecord();
      throw cancelledError();
    }
    if (!result?.uri || result.status !== 200) {
      // Keep the partial file and resume data so the next try continues.
      const paused = await resumable.pauseAsync().catch(() => null);
      const record = paused?.resumeData
        ? {
            path,
            resumeData: paused.resumeData,
            written: written,
            total: total,
          }
        : null;
      if (record) saveResume(record);
      throw new Error("The download stopped. Try again to continue.");
    }
    clearResumeRecord();
    onProgress(1, total || written, total || written);
    return result.uri;
  } catch (error) {
    if (signal?.cancelled) {
      await deleteAsync(path, { idempotent: true }).catch(() => {});
      clearResumeRecord();
      throw cancelledError();
    }
    if (!(error instanceof Error && /cancelled/i.test(error.message))) {
      const paused = await resumable.pauseAsync().catch(() => null);
      if (paused?.resumeData) {
        saveResume({
          path,
          resumeData: paused.resumeData,
          written,
          total,
        });
      }
    }
    throw error;
  } finally {
    clearCancel();
  }
};

/** A content:// address, which is what the Android installer accepts. */
export const contentUriFor = (path: string): Promise<string> =>
  getContentUriAsync(path);
