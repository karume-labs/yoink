import { Image, TouchableOpacity, View } from "react-native";
import {
  IconExternalLink,
  IconRotateClockwise,
  IconShare,
  IconTrash,
} from "tabler-icons-react-native";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { platformLabel } from "@/features/extractor/types";

interface HistoryCardProps {
  author?: string;
  title?: string;
  platform: string;
  filename: string;
  mediaType?: string;
  coverUrl?: string;
  onRedownload?: () => void;
  onShare?: () => void;
  onOpen?: () => void;
  onDelete?: () => void;
}

function mediaLabel(mediaType?: string): string {
  if (mediaType === "image") return "Photo";
  if (mediaType === "audio") return "Audio";
  return "Video";
}

export function HistoryCard({
  author,
  title,
  platform,
  filename,
  mediaType,
  coverUrl,
  onRedownload,
  onShare,
  onOpen,
  onDelete,
}: HistoryCardProps) {
  return (
    <Card className="flex-row items-center p-3 py-3 gap-0 shadow-none">
      {coverUrl ? (
        <Image
          source={{ uri: coverUrl }}
          className="w-12 h-12 rounded-md bg-popover mr-3"
          resizeMode="cover"
        />
      ) : (
        <View className="w-12 h-12 rounded-md bg-popover mr-3 items-center justify-center">
          <Text variant="mono" className="text-muted-foreground text-[10px]">
            {platformLabel(platform)}
          </Text>
        </View>
      )}

      <View className="flex-1 mr-2">
        <Text variant="title" numberOfLines={1}>
          {title || author || "Unknown"} - {platformLabel(platform)}
        </Text>
        <Text
          variant="mono"
          className="text-muted-foreground mt-1"
          numberOfLines={1}
        >
          {mediaLabel(mediaType)} · {filename}
        </Text>
      </View>

      <View className="flex-row items-center gap-1.5 shrink-0">
        {onRedownload && (
          <TouchableOpacity
            onPress={onRedownload}
            className="p-2 bg-popover rounded-md active:bg-border"
            accessibilityLabel="Redownload"
          >
            <Icon
              as={IconRotateClockwise}
              className="text-foreground"
              size={16}
            />
          </TouchableOpacity>
        )}
        {onShare && (
          <TouchableOpacity
            onPress={onShare}
            className="p-2 bg-popover rounded-md active:bg-border"
            accessibilityLabel="Share download"
          >
            <Icon as={IconShare} className="text-foreground" size={16} />
          </TouchableOpacity>
        )}
        {onOpen && (
          <TouchableOpacity
            onPress={onOpen}
            className="p-2 bg-popover rounded-md active:bg-border"
            accessibilityLabel="Open download"
          >
            <Icon as={IconExternalLink} className="text-foreground" size={16} />
          </TouchableOpacity>
        )}
        {onDelete && (
          <TouchableOpacity
            onPress={onDelete}
            className="p-2 bg-popover rounded-md active:bg-border"
            accessibilityLabel="Delete download"
          >
            <Icon as={IconTrash} className="text-destructive" size={16} />
          </TouchableOpacity>
        )}
      </View>
    </Card>
  );
}
