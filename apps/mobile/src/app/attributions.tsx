import { useRouter } from "expo-router";
import {
  Image,
  Linking,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import {
  IconArrowUpRight,
  IconChevronLeft,
  IconRotateClockwise,
  IconSparkles,
} from "tabler-icons-react-native";
import { Icon } from "@/components/ui/icon";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { CreditLine } from "@/features/credits/components/CreditLine";
import { refreshCredits } from "@/features/credits/creditSource";
import { useCreditsStore } from "@/features/credits/creditsStore";
import { ATTRIBUTION_URL, PORTFOLIO_URL } from "@/lib/constants";
import { useSettingsStore } from "@/stores/settingsStore";

// About > Karume Labs. It holds the Karume Labs about, the one permanent list
// of the developer's other projects, and the controls for the quiet credit
// cards shown at rest moments.
export default function AttributionsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const creditsEnabled = useSettingsStore(
    (state) => state.creditsEnabled ?? true,
  );
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const list = useCreditsStore((state) => state.list);
  const setList = useCreditsStore((state) => state.setList);
  const dismissed = useCreditsStore((state) => state.dismissed);
  const resetDismissals = useCreditsStore((state) => state.resetDismissals);
  const debugResetCaps = useCreditsStore((state) => state.debugResetCaps);
  // The studio card is this page itself, so it is not one of the other
  // projects in the list.
  const projects = list.items.filter((item) => item.category !== "studio");

  const dismissedCount = Object.values(dismissed).filter(
    (until) => until > Date.now(),
  ).length;

  return (
    <View className="flex-1 bg-background">
      <SafeAreaView edges={["top"]}>
        <View className="flex-row items-center gap-3 px-4 py-3">
          <TouchableOpacity
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Back"
            className="size-10 items-center justify-center rounded-md border border-border/10 bg-muted/60"
          >
            <Icon as={IconChevronLeft} size={20} className="text-foreground" />
          </TouchableOpacity>
          <Text variant="display" className="text-foreground">
            Karume Labs
          </Text>
        </View>
      </SafeAreaView>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: insets.bottom + 24,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-8 items-center">
          <Image
            source={require("@/../assets/credits/karume.png")}
            style={{ width: 96, height: 96 }}
            resizeMode="contain"
          />
          <Text className="text-2xl font-bold text-foreground">
            Karume Labs
          </Text>
          <Text className="mt-1 text-center text-[15px] leading-[22px] text-muted-foreground">
            I just never thought I couldn't
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openURL(PORTFOLIO_URL)}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel="Portfolio"
            className="mt-4 min-h-9 flex-row items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-4"
          >
            <Text className="text-[13px] font-semibold leading-[18px] text-primary">
              karume.one
            </Text>
            <Icon as={IconArrowUpRight} size={14} className="text-primary" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => Linking.openURL(ATTRIBUTION_URL)}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel="Attribution"
            className="mt-2 min-h-9 flex-row items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-4"
          >
            <Text className="text-[13px] font-semibold leading-[18px] text-primary">
              Attribution
            </Text>
            <Icon as={IconArrowUpRight} size={14} className="text-primary" />
          </TouchableOpacity>
        </View>

        <Text className="mb-4 text-[15px] font-semibold uppercase leading-[22px] tracking-wider text-muted-foreground">
          About
        </Text>
        <View className="mb-8 rounded-md border border-border/50 bg-card p-5">
          <Text className="text-[15px] leading-[22px] text-muted-foreground">
            Karume Labs is my small studio for useful apps. Yoink is one of
            them, and the projects below are the others. Each one is built with
            care for a small, real problem.
          </Text>
        </View>

        <Text className="mb-4 text-[15px] font-semibold uppercase leading-[22px] tracking-wider text-muted-foreground">
          My other projects
        </Text>
        <View className="mb-8 overflow-hidden rounded-md border border-border/50 bg-card">
          {projects.map((project, index) => (
            <View
              key={project.id}
              className={index > 0 ? "border-t border-border/10" : ""}
            >
              <CreditLine item={project} inList />
            </View>
          ))}
          {projects.length === 0 && (
            <Text className="p-5 text-[13px] leading-[18px] text-muted-foreground">
              No projects to show.
            </Text>
          )}
        </View>

        <Text className="mb-4 text-[15px] font-semibold uppercase leading-[22px] tracking-wider text-muted-foreground">
          Credits at rest
        </Text>
        <View className="overflow-hidden rounded-md border border-border/50 bg-card">
          <View className="flex-row items-center justify-between p-5">
            <View className="flex-1 flex-row items-center gap-4">
              <View className="size-10 items-center justify-center rounded-md bg-primary/10">
                <Icon as={IconSparkles} className="text-primary" size={20} />
              </View>
              <View className="flex-1">
                <Text className="text-[17px] font-semibold leading-[24px] text-foreground">
                  Show credits for my other projects
                </Text>
                <Text className="text-[13px] leading-[18px] text-muted-foreground">
                  One quiet card at rest moments. Off stops the check for new
                  ones.
                </Text>
              </View>
            </View>
            <Switch
              checked={creditsEnabled}
              onCheckedChange={(value) =>
                updateSettings({ creditsEnabled: value })
              }
              accessibilityLabel="Show credits for my other projects"
            />
          </View>

          <TouchableOpacity
            onPress={resetDismissals}
            activeOpacity={0.7}
            className="flex-row items-center justify-between border-t border-border/10 p-5"
          >
            <View className="flex-1">
              <Text className="text-[17px] font-semibold leading-[24px] text-foreground">
                Reset dismissed items
              </Text>
              <Text className="text-[13px] leading-[18px] text-muted-foreground">
                {dismissedCount === 0
                  ? "Nothing is dismissed"
                  : `${dismissedCount} hidden for 30 days. Tap to show them again.`}
              </Text>
            </View>
            <Icon
              as={IconRotateClockwise}
              size={18}
              className="text-muted-foreground/60"
            />
          </TouchableOpacity>

          {__DEV__ && (
            <TouchableOpacity
              onPress={async () => {
                const result = await refreshCredits({ force: true });
                setList(result.list);
              }}
              activeOpacity={0.7}
              className="flex-row items-center justify-between border-t border-border/10 p-5"
            >
              <View className="flex-1">
                <Text className="text-[17px] font-semibold leading-[24px] text-foreground">
                  Refresh now (debug)
                </Text>
                <Text className="text-[13px] leading-[18px] text-muted-foreground">
                  Ignores the 12 hour wait. Debug builds only.
                </Text>
              </View>
              <Icon
                as={IconRotateClockwise}
                size={18}
                className="text-muted-foreground/60"
              />
            </TouchableOpacity>
          )}

          {__DEV__ && (
            <TouchableOpacity
              onPress={() => {
                debugResetCaps();
              }}
              activeOpacity={0.7}
              className="flex-row items-center justify-between border-t border-border/10 p-5"
            >
              <View className="flex-1">
                <Text className="text-[17px] font-semibold leading-[24px] text-foreground">
                  Allow a show now (debug)
                </Text>
                <Text className="text-[13px] leading-[18px] text-muted-foreground">
                  Turns off the first-day and daily caps. Debug builds only.
                </Text>
              </View>
              <Icon
                as={IconRotateClockwise}
                size={18}
                className="text-muted-foreground/60"
              />
            </TouchableOpacity>
          )}
        </View>

        <Text className="mt-4 text-[13px] leading-[18px] text-muted-foreground/70">
          Credits never appear while you are scrolling or typing, and they never
          push the screen around. They are links to my own projects. No
          tracking, and the only requests are for the list and its icons.
        </Text>
      </ScrollView>
    </View>
  );
}
