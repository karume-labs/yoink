import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export interface ChipOption<T extends string> {
  value: T;
  label: string;
}

interface OptionChipsProps<T extends string> {
  options: ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function OptionChips<T extends string>({
  options,
  value,
  onChange,
  className,
}: OptionChipsProps<T>) {
  return (
    <View className={cn("flex-row flex-wrap gap-2", className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            className={cn(
              "rounded-md border px-3 py-2 active:opacity-80",
              active
                ? "border-primary bg-primary"
                : "border-border bg-secondary",
            )}
          >
            <Text
              variant="body"
              className={cn(
                "text-[12px]",
                active
                  ? "font-semibold text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
