import { Image, TouchableOpacity, View } from "react-native";
import {
  IconAlertTriangle,
  IconCheck,
  IconExternalLink,
  IconRotateClockwise,
  IconTrash,
} from "tabler-icons-react-native";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { TapeProgress } from "@/components/ui/progress";
import { Text } from "@/components/ui/text";
import type { DownloadStatus } from "@/features/downloads/types";
import { platformLabel } from "@/features/extractor/types";

interface DownloadCardProps {
  title?: string;
  author?: string;
  platform: string;
  coverUrl?: string;
  status: DownloadStatus;
  progress?: number; // 0 to 1
  error?: string;
  attempts?: number;
  totalItems?: number;
  completedItems?: number;
  onRetry?: () => void;
  onRemove?: () => void;
  onOpen?: () => void;
}

function statusText(
  status: DownloadStatus,
  attempts = 0,
  completedItems?: number,
  totalItems?: number,
): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "extracting":
      return "Fetching media...";
    case "downloading":
      if (totalItems && totalItems > 1) {
        const current = Math.min(totalItems, (completedItems ?? 0) + 1);
        return `Downloading item ${current}/${totalItems}`;
      }
      return "Downloading...";
    case "saving":
      return "Saving to gallery...";
    case "retrying":
      return attempts > 0
        ? `Retrying automatically (${attempts} failed attempt${attempts === 1 ? "" : "s"})`
        : "Retrying automatically...";
    case "complete":
      return "Saved to gallery";
    case "error":
      return attempts > 0
        ? `Failed after ${attempts} attempt${attempts === 1 ? "" : "s"}`
        : "Failed";
    default:
      return status;
  }
}

export function DownloadCard({
  title,
  author,
  platform,
  coverUrl,
  status,
  progress = 0,
  error,
  attempts,
  totalItems,
  completedItems,
  onRetry,
  onRemove,
  onOpen,
}: DownloadCardProps) {
  const showProgress = status === "downloading" || status === "saving";
  const label = author || title || "Unknown";

  return (
    <Card className="gap-0 p-3 py-3 shadow-none">
      <View className="flex-row items-start gap-3">
        {coverUrl ? (
          <Image
            source={{ uri: coverUrl }}
            className="h-12 w-12 rounded-md bg-popover"
            resizeMode="cover"
          />
        ) : (
          <View className="h-12 w-12 items-center justify-center rounded-md bg-popover">
            <Text variant="mono" className="text-[9px] text-muted-foreground">
              {platformLabel(platform)}
            </Text>
          </View>
        )}

        <View className="flex-1">
          <Text variant="title" numberOfLines={1}>
            {label} - {platformLabel(platform)}
          </Text>
          <Text
            variant="mono"
            className="mt-1 text-muted-foreground"
            numberOfLines={2}
          >
            {statusText(status, attempts, completedItems, totalItems)}
          </Text>
          {error && (status === "error" || status === "retrying") ? (
            <Text
              variant="caption"
              className={`mt-1 leading-4 ${
                status === "error"
                  ? "text-destructive"
                  : "text-muted-foreground"
              }`}
              numberOfLines={3}
            >
              {error}
            </Text>
          ) : null}
          {showProgress || (status === "retrying" && progress > 0) ? (
            <View className="mt-2">
              <TapeProgress progress={progress} segments={15} />
            </View>
          ) : null}
        </View>

        <View className="flex-row items-center gap-1.5 shrink-0">
          {status === "complete" && (
            <Icon as={IconCheck} className="text-success" />
          )}
          {status === "error" && (
            <Icon as={IconAlertTriangle} className="text-destructive" />
          )}
          {status === "complete" && onOpen && (
            <TouchableOpacity
              onPress={onOpen}
              className="rounded-md bg-popover p-2 active:bg-border"
              accessibilityLabel="Open download"
            >
              <Icon
                as={IconExternalLink}
                className="text-foreground"
                size={16}
              />
            </TouchableOpacity>
          )}
          {(status === "error" ||
            status === "retrying" ||
            status === "complete") &&
            onRetry && (
              <TouchableOpacity
                onPress={onRetry}
                className="rounded-md bg-popover p-2 active:bg-border"
                accessibilityLabel={
                  status === "complete" ? "Redownload" : "Retry download"
                }
              >
                <Icon
                  as={IconRotateClockwise}
                  className="text-foreground"
                  size={16}
                />
              </TouchableOpacity>
            )}
          {onRemove && (
            <TouchableOpacity
              onPress={onRemove}
              className="rounded-md bg-popover p-2 active:bg-border"
              accessibilityLabel="Remove download"
            >
              <Icon
                as={IconTrash}
                className="text-muted-foreground"
                size={16}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Card>
  );
}
