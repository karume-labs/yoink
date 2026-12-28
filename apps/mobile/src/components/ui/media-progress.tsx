import { View } from "react-native";
import { Text } from "@/components/ui/text";
import { etaSeconds, formatEta, formatSize, formatSpeed } from "@/lib/format";
import { cn } from "@/lib/utils";

export type MediaProgressState =
  | "queued"
  | "downloading"
  | "paused"
  | "complete";

interface MediaProgressProps {
  /** 0 to 1. */
  progress: number;
  state?: MediaProgressState;
  /** Bytes per second, shown on the right while downloading. */
  speed?: number;
  /** Total bytes, used for the time left and the size line. */
  totalBytes?: number;
  /** Small line under the bar, e.g. "Keeps going if you close this". */
  note?: string;
  /** Overrides the downloaded / total size line under the bar. */
  detail?: string;
  className?: string;
}

const STATE_LABEL: Record<MediaProgressState, string> = {
  queued: "Queued",
  downloading: "Downloading",
  paused: "Paused",
  complete: "Complete",
};

export const MediaProgress = ({
  progress,
  state = "downloading",
  speed = 0,
  totalBytes,
  note,
  detail,
  className,
}: MediaProgressProps) => {
  const clamped = Math.min(1, Math.max(0, progress));
  const percent = Math.round(clamped * 100);
  const isDownloading = state === "downloading";
  const eta = isDownloading ? etaSeconds(clamped, totalBytes, speed) : null;
  const etaText = eta != null ? formatEta(eta) : "";
  const leftLine = `${percent}%${etaText ? ` · ${etaText}` : ""}`;
  const rightLine =
    isDownloading && speed > 0 ? formatSpeed(speed) : STATE_LABEL[state];
  const detailText =
    detail ??
    (totalBytes && totalBytes > 0
      ? `${formatSize(totalBytes * clamped)} of ${formatSize(totalBytes)}`
      : "");
  const showFooter = Boolean(note || detailText);

  return (
    <View className={className}>
      <View className="mb-1.5 flex-row items-center justify-between">
        <Text className="text-[13px] font-semibold leading-[18px] text-foreground">
          {leftLine}
        </Text>
        <Text className="text-[13px] font-medium leading-[18px] text-muted-foreground">
          {rightLine}
        </Text>
      </View>

      <View className="h-1.5 w-full overflow-hidden rounded-md bg-muted">
        <View
          className={cn(
            "h-full rounded-md",
            state === "paused" ? "bg-muted-foreground/50" : "bg-primary",
          )}
          style={{ width: `${clamped * 100}%` }}
        />
      </View>

      {showFooter ? (
        <View className="mt-1.5 flex-row items-center justify-between">
          <Text
            numberOfLines={1}
            className="flex-1 text-[13px] leading-[18px] text-muted-foreground"
          >
            {note ?? ""}
          </Text>
          {detailText ? (
            <Text className="ml-2 text-[13px] leading-[18px] text-muted-foreground">
              {detailText}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};
