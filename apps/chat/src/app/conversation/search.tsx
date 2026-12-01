import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { router } from "expo-router"
import { Platform } from "expo"
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  TouchableWithoutFeedback,
  View,
} from "react-native"
import { FlashList, type ListRenderItem } from "@shopify/flash-list"
import { eq } from "drizzle-orm"
import { useLiveQuery } from "drizzle-orm/expo-sqlite"
import { SafeArea, SearchBar, Spinner, Text, useThemeColors } from "@repo/ui"
import type { ConversationUserProfileWithStatus } from "@repo/types/schema"
import { usersApi } from "@/api/users.api"
import { cacheProfiles, profileFromRow, useLocalDb } from "@/db"
import { conversations as conversationsTable, profiles as profilesTable } from "@/db/schema"
import { useIdentity } from "@/context/AuthContext"
import { AppHeader } from "@/components/app-header"
import { UserAvatar } from "@/components/user-avatar"

type SearchTab = "local" | "online"

const ONLINE_SEARCH_DEBOUNCE_MS = 350
const MIN_QUERY_LENGTH = 1

const TABS: { key: SearchTab; label: string }[] = [
  { key: "local", label: "On this device" },
  { key: "online", label: "Search all users" },
]

/** Composite id for the direct chat between two users (ids sorted, like the server). */
function directConversationId(a: string, b: string): string {
  const [first, second] = [a, b].sort()
  return `DIRECT#${first}#${second}`
}

/** One user row: avatar, display name, @username; tap opens the chat. */
function UserResultRow({
  profile,
  onPress,
}: {
  profile: ConversationUserProfileWithStatus
  onPress: (profile: ConversationUserProfileWithStatus) => void
}) {
  const colors = useThemeColors()
  const name = profile.fullName || profile.username

  return (
    <Pressable
      onPress={() => onPress(profile)}
      accessibilityRole="button"
      accessibilityLabel={`Open chat with ${name}`}
      className="flex-row items-center gap-3 px-4 py-2.5 active:bg-secondary/60"
    >
      <View className="relative">
        <UserAvatar size={48} avatar={profile.avatar} name={name} />
        {profile.status === "ONLINE" ? (
          <View
            className="absolute -bottom-0.5 -end-0.5 h-3.5 w-3.5 rounded-full border-2 bg-green-500"
            style={{ borderColor: colors.background }}
            accessibilityLabel="Online"
          />
        ) : null}
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="large" numberOfLines={1} className="shrink leading-6">
          {name}
        </Text>
        <Text variant="small" numberOfLines={1} className="leading-4 text-muted-foreground">
          @{profile.username}
        </Text>
      </View>
    </Pressable>
  )
}

/**
 * User search with two scopes: cached profiles (instant, offline) and the
 * server's username prefix search. Tapping a result opens (or creates) the
 * direct conversation.
 */
export default function SearchChats() {
  const identity = useIdentity()
  const currentUserId = identity?.id ?? null
  const { db } = useLocalDb()

  const [query, setQuery] = useState("")
  const [tab, setTab] = useState<SearchTab>("local")
  const [onlineResults, setOnlineResults] = useState<ConversationUserProfileWithStatus[]>([])
  const [onlineLoading, setOnlineLoading] = useState(false)
  const [onlineError, setOnlineError] = useState(false)
  const requestIdRef = useRef(0)

  const normalized = query.trim().toLowerCase()
  const hasQuery = normalized.length >= MIN_QUERY_LENGTH

  // Local: live query over cached profiles (own row excluded in the memo).
  const localQuery = useMemo(() => db.select().from(profilesTable), [db])
  const { data: localRows } = useLiveQuery(localQuery, [localQuery])

  const localResults = useMemo(() => {
    if (!hasQuery) return []
    return localRows
      .filter((row) => row.userId !== currentUserId)
      .filter((row) => row.username.toLowerCase().startsWith(normalized))
      .map((row) => profileFromRow(row))
  }, [localRows, normalized, hasQuery, currentUserId])

  // Online: debounced prefix search; results are cached so they show locally.
  useEffect(() => {
    if (tab !== "online") return

    const requestId = ++requestIdRef.current
    const timer = setTimeout(() => {
      if (normalized.length < MIN_QUERY_LENGTH) {
        setOnlineResults([])
        setOnlineLoading(false)
        setOnlineError(false)
        return
      }

      setOnlineLoading(true)
      setOnlineError(false)
      void usersApi
        .searchByUsername(normalized)
        .then((results) => {
          if (requestId !== requestIdRef.current) return
          setOnlineResults(results.filter((user) => user.userId !== currentUserId))
          void cacheProfiles(db, results).catch(() => undefined)
        })
        .catch(() => {
          if (requestId === requestIdRef.current) setOnlineError(true)
        })
        .finally(() => {
          if (requestId === requestIdRef.current) setOnlineLoading(false)
        })
    }, ONLINE_SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [tab, normalized, currentUserId, db])

  const openChat = useCallback(
    async (profile: ConversationUserProfileWithStatus) => {
      if (!currentUserId) return

      // Have we already got this direct chat cached? Open it if so; otherwise
      // show the public profile, which offers to start the conversation.
      const conversationId = directConversationId(currentUserId, profile.userId)
      const existing = await db
        .select({ conversationId: conversationsTable.conversationId })
        .from(conversationsTable)
        .where(eq(conversationsTable.conversationId, conversationId))
        .limit(1)

      if (existing.length > 0) {
        router.dismissTo({
          pathname: "/conversation/[id]",
          params: {
            id: conversationId,
            name: profile.fullName || profile.username,
            ...(profile.avatar ? { avatar: profile.avatar } : {}),
          },
        })
        return
      }

      router.push(`/u/${encodeURIComponent(profile.username)}`)
    },
    [currentUserId, db],
  )

  const renderItem = useCallback<ListRenderItem<ConversationUserProfileWithStatus>>(
    ({ item }) => <UserResultRow profile={item} onPress={openChat} />,
    [openChat],
  )

  const results = tab === "local" ? localResults : onlineResults

  const emptyState = !hasQuery ? (
    <View className="items-center px-8 py-16">
      <Text variant="muted" className="text-center">
        Search for people by username.
      </Text>
    </View>
  ) : tab === "local" ? (
    <View className="items-center gap-1 px-8 py-16">
      <Text variant="large" className="text-center">
        No one here matches “{query.trim()}”
      </Text>
      <Text variant="muted" className="text-center">
        Try searching all users to find more people.
      </Text>
    </View>
  ) : onlineLoading ? (
    <View className="items-center px-8 py-16">
      <Spinner />
    </View>
  ) : onlineError ? (
    <View className="items-center px-8 py-16">
      <Text variant="muted" className="text-center">
        Couldn’t search right now. Check your connection and try again.
      </Text>
    </View>
  ) : (
    <View className="items-center px-8 py-16">
      <Text variant="muted" className="text-center">
        No users found for “{query.trim()}”.
      </Text>
    </View>
  )

  return (
    <SafeArea edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        className="flex-1"
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === "ios" ? 64 : 0}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} disabled={!Keyboard.isVisible()}>
          <View className="flex-1 bg-background">
            <AppHeader title="Search" bordered={false} />
            <View className="px-4 pt-1">
              <SearchBar
                value={query}
                onChangeText={setQuery}
                onClear={() => setQuery("")}
                placeholder="Search by username"
                autoFocus
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View className="flex-row gap-6 px-4 pt-3">
              {TABS.map(({ key, label }) => {
                const active = tab === key
                return (
                  <Pressable
                    key={key}
                    onPress={() => setTab(key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={label}
                    className="items-center gap-1.5 pb-1"
                  >
                    <Text
                      className={`text-base ${active ? "font-semibold text-primary" : "font-medium text-muted-foreground"}`}
                    >
                      {label}
                    </Text>
                    <View
                      className={`h-[3px] w-8 rounded-full ${active ? "bg-primary" : "bg-transparent"}`}
                    />
                  </Pressable>
                )
              })}
            </View>

            {results.length === 0 ? (
              emptyState
            ) : (
              <FlashList
                data={results}
                renderItem={renderItem}
                keyExtractor={(item) => item.userId}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 24 }}
              />
            )}
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeArea>
  )
}
