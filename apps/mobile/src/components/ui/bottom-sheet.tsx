import type React from "react";
import { Modal, Pressable, View } from "react-native";
import Animated, { SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function BottomSheet({ visible, onClose, children }: BottomSheetProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end">
        <Pressable
          className="absolute inset-0 bg-background/70"
          onPress={onClose}
          accessibilityLabel="Close sheet"
        />
        <Animated.View
          entering={SlideInDown.duration(220)}
          style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          className="max-h-[92%] rounded-t-2xl border-t border-border bg-card px-4 pt-3"
        >
          <View className="mb-2 h-1 w-10 self-center rounded-full bg-border" />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}
