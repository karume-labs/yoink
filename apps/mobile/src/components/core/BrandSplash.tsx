import { useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BACKGROUND } from "@/lib/colors";

// The native splash uses expo-splash-screen's default imageWidth of 200 dp and
// shows this same Yoink mark. Keeping the same size here means the logo does
// not jump when the native splash hands over to this overlay.
const MARK_SIZE = 200;
const FADE_MS = 260;
// Hold the maker line on screen after the native splash has hidden, so it is
// readable and does not flash away during a fast start.
const MIN_SHOW_MS = 1600;

const SPLASH_LOGO = require("@/../assets/images/splash-icon.png");
const KARUME_LOGO = require("@/../assets/credits/karume.png");

interface BrandSplashProps {
  /** The app is ready, so the overlay can fade straight into the first screen. */
  ready: boolean;
  /** Go straight to the screen behind with no fade, e.g. an update block. */
  skipFade?: boolean;
  /** Called once the overlay is on screen so the native splash can hide. */
  onShown: () => void;
  onDone: () => void;
}

// The start screen after the Android splash: the Yoink mark in the middle and
// a quiet "Made by Karume Labs" line with the Karume Labs logo at the bottom.
export const BrandSplash: React.FC<BrandSplashProps> = ({
  ready,
  skipFade = false,
  onShown,
  onDone,
}) => {
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(1)).current;
  const shownRef = useRef(false);
  const [shown, setShown] = useState(false);
  const [minShown, setMinShown] = useState(false);

  // Start the hold timer only once this overlay has laid out and starts to
  // replace the native splash. Starting it at mount could let the line fade
  // out while the native splash is still covering it.
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setMinShown(true), MIN_SHOW_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  useEffect(() => {
    if (!ready || !shown || !minShown) return;
    // A launch update block takes over with no fade: the splash goes away in
    // the same commit that opens the block, so the home screen never shows.
    if (skipFade) {
      onDone();
      return;
    }
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: FADE_MS,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) onDone();
    });
    return () => fade.stop();
  }, [ready, shown, minShown, skipFade, opacity, onDone]);

  const handleLayout = () => {
    if (shownRef.current) return;
    shownRef.current = true;
    setShown(true);
    onShown();
  };

  return (
    <Animated.View
      onLayout={handleLayout}
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: BACKGROUND,
          opacity,
          zIndex: 100,
          elevation: 100,
        },
      ]}
    >
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Image
          source={SPLASH_LOGO}
          style={{ width: MARK_SIZE, height: MARK_SIZE }}
          resizeMode="contain"
        />
      </View>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: insets.bottom + 32,
          alignItems: "center",
        }}
      >
        <View className="flex-row items-center gap-2">
          {/* The Karume Labs mark in its own colours, straight on the black
              splash with no tile or white background behind it. */}
          <Image
            source={KARUME_LOGO}
            style={{ width: 30, height: 30 }}
            resizeMode="contain"
          />
          <Text className="text-[13px] leading-[18px] font-semibold tracking-[0.3px] text-foreground">
            Made by Karume Labs
          </Text>
        </View>
      </View>
    </Animated.View>
  );
};
