import type { ReactNode } from "react"
import type { ViewProps } from "react-native"
import { Pressable, View } from "react-native"
import { router } from "expo-router"
import { ChevronLeft } from "lucide-react-native"
import { Text, useThemeColors } from "@repo/ui"

export interface AppHeaderProps {
  title: string
  /** Right-side accessory, e.g. an options button. */
  right?: ReactNode
  /** Override the back behaviour; defaults to go back, else home. */
  onBack?: () => void
  /** Measurement hook for menus anchored below the header. */
  onLayout?: ViewProps["onLayout"]
  /** Draw the bottom border (default true). */
  bordered?: boolean
}

/** Shared screen header: back button on the left, title, optional right action. */
export function AppHeader({ title, right, onBack, onLayout, bordered = true }: AppHeaderProps) {
  const colors = useThemeColors()
  const goBack = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))

  return (
    <View
      className={`flex-row items-center gap-2 px-2 py-2 ${bordered ? "border-b border-border" : ""}`}
      onLayout={onLayout}
    >
      <Pressable
        onPress={goBack}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        className="h-10 w-10 items-center justify-center rounded-full active:bg-secondary"
      >
        <ChevronLeft size={24} color={colors.foreground} />
      </Pressable>
      <Text variant="large" numberOfLines={1} className="flex-1 text-base">
        {title}
      </Text>
      {right}
    </View>
  )
}
