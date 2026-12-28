import {
  Image,
  type ImageSourcePropType,
  TouchableOpacity,
  View,
} from "react-native";
import { IconArrowUpRight, IconX } from "tabler-icons-react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { openCredit } from "../open";
import { type CreditItem, isAllowedCreditUrl } from "../types";

// The bundled icons. A remote iconUrl wins when the JSON sets one; without
// either, the first letter of the name stands in, so nothing is ever broken.
const ICONS: Record<string, ImageSourcePropType> = {
  pennywise: require("../../../../assets/credits/pennywise.png"),
  seiyuu: require("../../../../assets/credits/seiyuu.png"),
  doki: require("../../../../assets/credits/doki.png"),
  yoink: require("../../../../assets/credits/yoink.png"),
  cue: require("../../../../assets/credits/cue.png"),
  karume: require("../../../../assets/credits/karume.png"),
};

interface CreditLineProps {
  item: CreditItem;
  onDismiss?: () => void;
  /** Compact card for the corner of a player/HUD. */
  onVideo?: boolean;
  /** A row inside the projects list instead of a standalone card. */
  inList?: boolean;
  className?: string;
}

const CreditIcon: React.FC<{
  item: CreditItem;
  sizeClass: string;
  textClass: string;
}> = ({ item, sizeClass, textClass }) => {
  const localIcon = item.iconAsset ? ICONS[item.iconAsset] : undefined;
  const remoteIcon =
    item.iconUrl && isAllowedCreditUrl(item.iconUrl)
      ? { uri: item.iconUrl }
      : undefined;

  // Every logo sits directly on the card in its own colours, with no tile
  // behind it.
  return (
    <View className={`${sizeClass} items-center justify-center`}>
      {remoteIcon || localIcon ? (
        <Image
          source={remoteIcon ?? localIcon}
          className="h-full w-full"
          resizeMode="contain"
        />
      ) : (
        <Text className={textClass}>{item.name.slice(0, 1)}</Text>
      )}
    </View>
  );
};

/**
 * A quiet card for the developer's own projects, shown at rest moments: a
 * small brand label, the project icon, name and tagline, and a link out.
 */
export const CreditLine: React.FC<CreditLineProps> = ({
  item,
  onDismiss,
  onVideo = false,
  inList = false,
  className = "",
}) => {
  const label = `From Karume Labs: ${item.name}. ${item.tagline}`;

  if (onVideo) {
    return (
      <View
        className={`rounded-md border border-primary/25 bg-card/95 ${className}`}
      >
        <View className="overflow-hidden rounded-md">
          <View className="flex-row items-center justify-between pb-0 pl-2.5 pr-1 pt-1">
            {onDismiss && (
              <TouchableOpacity
                onPress={onDismiss}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Hide this credit"
                className="size-6 items-center justify-center"
              >
                <Icon as={IconX} size={12} className="text-muted-foreground" />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            onPress={() => openCredit(item.url)}
            activeOpacity={0.75}
            accessibilityRole="link"
            accessibilityLabel={label}
            className="flex-row items-center gap-2 px-2.5 pb-2"
          >
            <CreditIcon
              item={item}
              sizeClass="size-7"
              textClass="text-[12px] font-bold leading-[16px] text-muted-foreground"
            />
            <View className="flex-1">
              <Text
                numberOfLines={1}
                className="text-[12px] font-bold leading-[16px] text-card-foreground"
              >
                {item.name}
              </Text>
              <Text
                numberOfLines={1}
                className="text-[11px] leading-[14px] text-muted-foreground"
              >
                {item.tagline}
              </Text>
            </View>
            <View className="size-5 items-center justify-center rounded-md bg-secondary">
              <Icon as={IconArrowUpRight} size={12} className="text-primary" />
            </View>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (inList) {
    return (
      <TouchableOpacity
        onPress={() => openCredit(item.url)}
        activeOpacity={0.7}
        accessibilityRole="link"
        accessibilityLabel={label}
        className={`flex-row items-center gap-3 p-4 ${className}`}
      >
        <CreditIcon
          item={item}
          sizeClass="size-10"
          textClass="text-[15px] font-bold leading-[22px] text-muted-foreground"
        />
        <View className="flex-1">
          <Text className="text-[15px] font-semibold leading-[22px] text-foreground">
            {item.name}
          </Text>
          <Text
            numberOfLines={1}
            className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground"
          >
            {item.tagline}
          </Text>
        </View>
        <View className="size-8 items-center justify-center rounded-md bg-muted/70">
          <Icon
            as={IconArrowUpRight}
            size={14}
            className="text-muted-foreground"
          />
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View
      className={`overflow-hidden rounded-md border border-primary/20 bg-card ${className}`}
    >
      <View className="flex-row items-center justify-between pb-0.5 pl-3 pr-2 pt-2">
        {onDismiss && (
          <TouchableOpacity
            onPress={onDismiss}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Hide this credit"
            className="size-7 items-center justify-center rounded-md bg-muted/60"
          >
            <Icon as={IconX} size={12} className="text-muted-foreground" />
          </TouchableOpacity>
        )}
      </View>
      <TouchableOpacity
        onPress={() => openCredit(item.url)}
        activeOpacity={0.75}
        accessibilityRole="link"
        accessibilityLabel={label}
        className="flex-row items-center gap-3 px-3 pb-3 pt-1"
      >
        <CreditIcon
          item={item}
          sizeClass="size-10"
          textClass="text-[15px] font-bold leading-[22px] text-muted-foreground"
        />
        <View className="flex-1">
          <Text
            numberOfLines={1}
            className="text-[15px] font-semibold leading-[22px] text-foreground"
          >
            {item.name}
          </Text>
          <Text
            numberOfLines={1}
            className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground"
          >
            {item.tagline}
          </Text>
        </View>
        <View className="size-8 items-center justify-center rounded-md bg-primary/15">
          <Icon as={IconArrowUpRight} size={14} className="text-primary" />
        </View>
      </TouchableOpacity>
    </View>
  );
};
