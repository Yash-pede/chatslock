import type { ReactNode } from "react"
import { Pressable, View } from "react-native"
import { BadgeCheck } from "lucide-react-native"
import { Text, cn, useThemeColors } from "@repo/ui"
import type { ChatListItem } from "@/components/chats/chat-list"
import { UserAvatar } from "@/components/user-avatar"
import { localDayKey, useDayBoundary } from "@/lib/use-day-boundary"

const AVATAR_SIZE = 54

/** Compact timestamp for the last message: today shows time, older shows date. */
function formatConversationTime(ms: number, todayKey: string): string {
  const date = new Date(ms)
  if (localDayKey(date) === todayKey) {
    return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export interface ConversationRowProps {
  item: ChatListItem
  onPress?: (item: ChatListItem) => void
  /** Optional right-side accessory, e.g. a selection indicator. */
  trailing?: ReactNode
}

export function ConversationRow({ item, onPress, trailing }: ConversationRowProps) {
  const colors = useThemeColors()
  const todayKey = useDayBoundary()
  const hasUnread = item.unreadCount > 0
  const name = item.peer?.fullName ?? item.peer?.username ?? "Unknown"
  const preview = item.lastMessagePreview ?? "Get started — say hello"

  return (
    <Pressable
      onPress={() => onPress?.(item)}
      accessibilityRole="button"
      accessibilityLabel={`Chat with ${name}`}
      className="flex-row items-center gap-3 px-4 active:bg-secondary/60"
    >
      <View className="relative">
        <UserAvatar size={AVATAR_SIZE} avatar={item.peer?.avatar} name={name} />
        {item.peer?.status === "ONLINE" ? (
          <View
            className="absolute -bottom-0.5 -end-0.5 h-3.5 w-3.5 rounded-full border-2 bg-green-500"
            style={{ borderColor: colors.background }}
            accessibilityLabel="Online"
          />
        ) : null}
      </View>

      <View className="flex-1 gap-1 border-b border-border/60 py-2.5">
        <View className="flex-row items-center gap-1">
          <Text variant="large" numberOfLines={1} className="shrink leading-6">
            {name}
          </Text>
          {item.peer ? (
            <BadgeCheck size={15} color={colors.mutedForeground} strokeWidth={2} />
          ) : null}
          <View className="flex-1" />
          {item.peer?.username ? (
            <Text
              variant="small"
              numberOfLines={1}
              className="shrink font-normal leading-4 text-muted-foreground"
            >
              @{item.peer.username}
            </Text>
          ) : null}
        </View>

        <View className="flex-row items-center gap-1.5">
          <Text
            variant="small"
            numberOfLines={1}
            className={cn(
              "flex-1",
              hasUnread ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {preview}
          </Text>
          {item.lastMessageAt != null ? (
            <Text
              variant="small"
              numberOfLines={1}
              className="min-w-[52px] shrink-0 text-right text-muted-foreground"
            >
              {formatConversationTime(item.lastMessageAt, todayKey)}
            </Text>
          ) : null}
          {hasUnread ? (
            <View className="min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5">
              <Text variant="small" className="text-xs font-semibold text-primary-foreground">
                {item.unreadCount > 99 ? "99+" : item.unreadCount}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {trailing ? <View className="justify-center">{trailing}</View> : null}
    </Pressable>
  )
}
