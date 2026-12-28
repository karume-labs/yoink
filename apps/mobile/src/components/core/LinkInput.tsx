import { TextInput, TouchableOpacity } from "react-native";
import { IconClipboard, IconX } from "tabler-icons-react-native";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { MUTED_FOREGROUND, PRIMARY } from "@/lib/colors";

interface LinkInputProps {
  value: string;
  onChangeText: (text: string) => void;
  onPaste?: () => void;
  onClear?: () => void;
  onSubmit?: () => void;
  isLoading?: boolean;
}

export function LinkInput({
  value,
  onChangeText,
  onPaste,
  onClear,
  onSubmit,
  isLoading,
}: LinkInputProps) {
  return (
    <Card className="flex-row items-center px-3 py-3 shadow-none gap-0">
      <Text variant="mono" className="text-primary mr-2">
        {">"}
      </Text>

      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder="paste a link"
        placeholderTextColor={MUTED_FOREGROUND}
        onSubmitEditing={onSubmit}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        className="flex-1 font-mono text-[12px] text-foreground outline-none"
        editable={!isLoading}
      />

      {onClear ? (
        <TouchableOpacity
          onPress={onClear}
          className="ml-2 p-1"
          activeOpacity={0.7}
          accessibilityLabel="Clear link"
        >
          <Icon as={IconX} color={MUTED_FOREGROUND} size={16} />
        </TouchableOpacity>
      ) : onPaste && !value ? (
        <TouchableOpacity
          onPress={onPaste}
          className="ml-2 p-1"
          activeOpacity={0.7}
          accessibilityLabel="Paste link"
        >
          <Icon as={IconClipboard} color={PRIMARY} size={16} />
        </TouchableOpacity>
      ) : null}
    </Card>
  );
}
