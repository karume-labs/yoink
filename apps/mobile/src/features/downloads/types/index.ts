import type { MediaKind, Platform } from "@/features/extractor/types";
import type { DownloadPreferences } from "@/features/preferences/types";

export type DownloadStatus =
  | "queued"
  | "extracting"
  | "downloading"
  | "saving"
  | "retrying"
  | "complete"
  | "error";

export interface DownloadJob {
  id: string;
  platform: Platform;
  sourceUrl: string;
  title?: string;
  author?: string;
  coverUrl?: string;
  localUri?: string;
  assetId?: string;
  /** Set for single-item downloads so consumers know how to open/share it. */
  mediaType?: MediaKind;
  status: DownloadStatus;
  progress: number; // 0 to 1
  error?: string;
  preferences: DownloadPreferences;
  /** Number of failed attempts so far (for automatic retry decisions). */
  attempts?: number;
  nextRetryAt?: number;
  totalItems?: number;
  completedItems?: number;
  /** When true, progress/completion notifications are posted for this job. */
  notify?: boolean;
  createdAt?: number;
  updatedAt?: number;
}
