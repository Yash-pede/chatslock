import type { ReactNode } from "react"
import { Pressable, Switch, View } from "react-native"
import { ChevronRight, type LucideIcon } from "lucide-react-native"
import { cn } from "../lib/utils"
import { Text } from "./text"
import { useThemeColors } from "./theme-provider"

/** Small uppercase section label rendered above a settings card. */
export function SettingsSectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text
      variant="small"
      className="px-1 font-semibold uppercase tracking-widest text-muted-foreground"
    >
      {children}
    </Text>
  )
}

/** Rounded card that groups rows; `destructive` styles it for danger actions. */
export function SettingsCard({
  children,
  destructive = false,
  className,
}: {
  children: ReactNode
  destructive?: boolean
  className?: string
}) {
  return (
    <View
      className={cn(
        "overflow-hidden rounded-2xl border bg-card",
        destructive ? "border-destructive/30" : "border-border",
        className,
      )}
    >
      {children}
    </View>
  )
}

export interface SettingsLinkRowProps {
  title: string
  description?: ReactNode
  value?: string
  icon?: LucideIcon
  /** Small primary pill shown next to the title (e.g. "This device"). */
  badge?: string
  /** Custom right-aligned content (spinner, action icon) rendered before the chevron. */
  trailing?: ReactNode
  onPress?: () => void
  destructive?: boolean
  /** Shows a chevron; defaults to true whenever `onPress` is set. */
  chevron?: boolean
  className?: string
}

/** Icon + title/description + optional value/trailing/chevron. Pressable when `onPress` is set. */
export function SettingsLinkRow({
  title,
  description,
  value,
  icon: Icon,
  badge,
  trailing,
  onPress,
  destructive = false,
  chevron,
  className,
}: SettingsLinkRowProps) {
  const colors = useThemeColors()
  const showChevron = chevron ?? Boolean(onPress)

  const content = (
    <>
      {Icon ? (
        <Icon size={16} color={destructive ? colors.destructive : colors.foreground} />
      ) : null}
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text
            numberOfLines={1}
            className={cn(
              "flex-1",
              destructive ? "font-medium text-destructive" : "font-medium text-foreground",
            )}
          >
            {title}
          </Text>
          {badge ? (
            <Text variant="small" className="shrink-0 text-primary">
              {badge}
            </Text>
          ) : null}
        </View>
        {description ? (
          typeof description === "string" ? (
            <Text variant="small" className="font-normal text-muted-foreground">
              {description}
            </Text>
          ) : (
            description
          )
        ) : null}
      </View>
      {value ? (
        <Text variant="small" className="font-normal text-muted-foreground">
          {value}
        </Text>
      ) : null}
      {trailing}
      {showChevron ? <ChevronRight size={18} color={colors.mutedForeground} /> : null}
    </>
  )

  if (!onPress) {
    return <View className={cn("flex-row items-center gap-3 px-4 py-4", className)}>{content}</View>
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      className={cn("flex-row items-center gap-3 px-4 py-4 active:bg-secondary/70", className)}
    >
      {content}
    </Pressable>
  )
}

export interface SettingsSwitchRowProps {
  title: string
  description?: string
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}

/** Title/description with a trailing boolean switch. */
export function SettingsSwitchRow({
  title,
  description,
  value,
  onChange,
  disabled,
}: SettingsSwitchRowProps) {
  const colors = useThemeColors()

  return (
    <View className="flex-row items-center justify-between gap-3 px-4 py-4">
      <View className="flex-1 gap-0.5">
        <Text className="font-medium text-foreground">{title}</Text>
        {description ? (
          <Text variant="small" className="font-normal text-muted-foreground">
            {description}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        accessibilityRole="switch"
        trackColor={{ false: colors.input, true: colors.primary }}
        thumbColor={colors.background}
      />
    </View>
  )
}
