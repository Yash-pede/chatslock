import { router, useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronDown } from "lucide-react-native"
import { FlashList, type ListRenderItem } from "@shopify/flash-list"
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TouchableWithoutFeedback,
  ImageBackground,
  View,
  useColorScheme,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Text,
  useToast,
  useThemeColors,
} from "@repo/ui"
import * as Clipboard from "expo-clipboard"
import { and, eq } from "drizzle-orm"
import { useLiveQuery } from "drizzle-orm/expo-sqlite"
import { getPeerUserId, MESSAGE_ACTION_WINDOW_MS } from "@repo/types/schema"
import type { PeerUserStatus } from "@repo/types/req"
import { usersApi } from "@/api/users.api"
import {
  cacheProfiles,
  profileFromRow,
  pinCachedMessage,
  starCachedConversation,
  unstarCachedConversation,
  unpinCachedMessage,
  useLocalDb,
} from "@/db"
import {
  conversations as conversationsTable,
  messages as messagesTable,
  profiles as profilesTable,
} from "@/db/schema"
import { useProfile } from "@/context/profile/ProfileContext"
import { useRealtime } from "@/context/RealtimeContext"
import {
  collectMedia,
  ConversationEmpty,
  ConversationHeader,
  ConversationListHeader,
  ConversationLoading,
  EditMessageDialog,
  MediaViewer,
  MessageActions,
  MessageBubble,
  MessageComposer,
  ReplyPreview,
  SwipeToReply,
  TypingBubble,
  useConversationMessages,
  useConversationMeta,
  useDocumentDownload,
  useJumpToMessage,
  useMessageListScroll,
  usePeerPresence,
  type ChatMessage,
} from "@/components/messages"

const styles = StyleSheet.create({
  listContent: { paddingBottom: 12 },
  row: { paddingVertical: 3, paddingHorizontal: 12 },
})

/** Hard cap on multi-select so a forward request can never be unbounded. */
const MAX_MESSAGE_SELECTION = 50

/** Above this many selected messages the Delete action is hidden. */
const MAX_DELETE_BATCH = 50

// Prefer `pendingId`: it stays the same before and after the server ack, so a
// just-sent row is reused instead of remounted (which would jump the list and
// reload the image).
const keyExtractor = (item: ChatMessage) => item.pendingId ?? item.uid

export default function ConversationScreen() {
  const colors = useThemeColors()
  const dark = useColorScheme() === "dark"
  const insets = useSafeAreaInsets()
  const { toast } = useToast()
  const { download } = useDocumentDownload()
  const params = useLocalSearchParams<{
    id: string
    name?: string
    avatar?: string
    unread?: string
  }>()
  const { user } = useProfile()

  const conversationId = params.id ?? ""
  const name = params.name ?? "Conversation"
  const avatar = params.avatar

  const {
    messages,
    status,
    reachedStart,
    loadingOlder,
    loadOlder,
    loadNewer,
    jumpToMessage,
    exitJump,
    jumpActive,
    send,
    sendMedia,
    sendAudio,
    retry,
    peerTyping,
    notifyTyping,
    editMessage,
    deleteMessage,
    dateSeparators,
  } = useConversationMessages(conversationId, user?.userId ?? null)

  const { listRef, awayFromBottom, onScroll, scrollToBottom, onLoad } =
    useMessageListScroll<ChatMessage>()

  const { jumpTo, highlightUid } = useJumpToMessage({
    listRef,
    messages,
    resolveMessage: jumpToMessage,
  })

  // Stable MVCP config: an inline literal re-anchors FlashList on every render.
  const maintainVisibleContentPosition = useMemo(() => ({ startRenderingFromBottom: true }), [])

  // Leaving a reply jump returns the list to the newest message.
  const wasJumpingRef = useRef(false)
  /** Set when the user sends; scrolls once the optimistic row actually lands. */
  const scrollOnNextMessageRef = useRef(false)
  useEffect(() => {
    if (wasJumpingRef.current && !jumpActive) scrollToBottom(false)
    wasJumpingRef.current = jumpActive
  }, [jumpActive, scrollToBottom])

  const lastMessageId = messages.at(-1)?.uid
  const lastMessageIdRef = useRef<string | undefined>(lastMessageId)
  useEffect(() => {
    const previous = lastMessageIdRef.current
    lastMessageIdRef.current = lastMessageId

    // The jump window swaps the whole list and manages its own positioning;
    // never auto-scroll to the bottom while it is active.
    if (!lastMessageId || jumpActive) return
    // First rows rendered: anchor at the newest row once. The list's `onLoad`
    // can fire before the data settles, which left the bottom half off-screen.
    if (previous === undefined) {
      scrollToBottom(false)
      return
    }
    if (previous === lastMessageId) return

    // Own send: the optimistic row just landed — jump immediately.
    if (scrollOnNextMessageRef.current) {
      scrollOnNextMessageRef.current = false
      scrollToBottom(false)
      return
    }

    if (!awayFromBottom) scrollToBottom(true)
  }, [lastMessageId, awayFromBottom, scrollToBottom, jumpActive])

  // Follow the typing bubble only when the user is already at the bottom.
  useEffect(() => {
    if (peerTyping && !awayFromBottom) scrollToBottom(true)
  }, [peerTyping, awayFromBottom, scrollToBottom])

  // When the composer's keyboard opens, keep the newest message visible above
  // it instead of letting the keyboard cover the bottom of the list.
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      scrollToBottom(true)
    })
    return () => sub.remove()
  }, [scrollToBottom])

  const media = useMemo(() => collectMedia(messages), [messages])

  const mediaRef = useRef(media)
  useEffect(() => {
    mediaRef.current = media
  }, [media])
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [peerPresence, setPeerPresence] = useState<{
    status: PeerUserStatus
    lastActiveAt: number
    username: string
  } | null>(null)
  const currentUserId = user?.userId ?? null
  const peerId = useMemo(
    () => (currentUserId ? getPeerUserId(conversationId, currentUserId) : null),
    [conversationId, currentUserId],
  )

  const { db } = useLocalDb()
  const { online } = useRealtime()
  const peerProfileQuery = useMemo(
    () =>
      db
        .select()
        .from(profilesTable)
        .where(eq(profilesTable.userId, peerId ?? "")),
    [db, peerId],
  )
  const { data: peerProfileRows } = useLiveQuery(peerProfileQuery, [peerProfileQuery])
  const cachedPeer = useMemo(() => {
    const row = peerProfileRows.find((item) => item.userId === peerId)
    return row ? profileFromRow(row) : null
  }, [peerId, peerProfileRows])

  const starredQuery = useMemo(
    () =>
      db
        .select({ starred: conversationsTable.starred })
        .from(conversationsTable)
        .where(
          and(
            eq(conversationsTable.ownerUserId, currentUserId ?? ""),
            eq(conversationsTable.conversationId, conversationId),
          ),
        ),
    [conversationId, currentUserId, db],
  )
  const { data: starredRows } = useLiveQuery(starredQuery, [starredQuery])
  const isStarred = starredRows[0]?.starred ?? false

  const {
    status: livePeerStatus,
    lastActiveAt: livePeerLastActiveAt,
    statusRef: livePeerStatusRef,
    lastActiveAtRef: livePeerLastActiveAtRef,
  } = usePeerPresence(conversationId, currentUserId)
  useConversationMeta(conversationId, currentUserId)
  // Live presence wins; the cached profile keeps the header usable offline.
  const headerPeer = peerPresence ?? cachedPeer
  const peerStatus = livePeerStatus ?? peerPresence?.status ?? cachedPeer?.status
  const peerLastActiveAt = livePeerLastActiveAt ?? headerPeer?.lastActiveAt

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  /** When the selection started; the edit window is measured from here. */
  const [selectedAt, setSelectedAt] = useState<number | null>(null)
  const [editTarget, setEditTarget] = useState<ChatMessage | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null)
  /** Messages queued for bulk delete (multi-select). */
  const [deleteBatch, setDeleteBatch] = useState<ChatMessage[] | null>(null)
  /** Snapshot of selected messages by uid, independent of the render window. */
  const [selectedMessages, setSelectedMessages] = useState<Map<string, ChatMessage>>(new Map())
  /** Message being replied to via swipe; shown above the composer. */
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null)

  // The reply preview sits above the composer and shrinks the list viewport,
  // so jump to the newest row when it appears to keep it from covering the
  // last message.
  useEffect(() => {
    if (replyTarget && !awayFromBottom) scrollToBottom(true)
  }, [replyTarget, scrollToBottom, awayFromBottom])

  const selectedCount = selectedIds.size
  const selectionActive = selectedCount > 0
  /** The single selected message; only meaningful when exactly one is picked. */
  const singleSelectedId = selectedCount === 1 ? [...selectedIds][0] : null
  const selectedMessage = singleSelectedId
    ? (messages.find((message) => message.uid === singleSelectedId) ?? null)
    : null

  const selectedStarredQuery = useMemo(
    () =>
      db
        .select({ pinned: messagesTable.pinned })
        .from(messagesTable)
        .where(eq(messagesTable.uid, singleSelectedId ?? "")),
    [db, singleSelectedId],
  )
  const { data: selectedStarredRows } = useLiveQuery(selectedStarredQuery, [selectedStarredQuery])
  const isMessageStarred = singleSelectedId ? (selectedStarredRows[0]?.pinned ?? false) : false

  // Edits are only offered within the window the backend enforces. The
  // selection time is captured in an event handler, never during render.
  const canEdit = Boolean(
    selectedMessage &&
    selectedMessage.isMine &&
    !selectedMessage.isDeleted &&
    selectedMessage.type === "TEXT" &&
    !selectedMessage.isSystem &&
    selectedMessage.status !== "failed" &&
    selectedAt !== null &&
    selectedAt - selectedMessage.createdAt <= MESSAGE_ACTION_WINDOW_MS,
  )

  const mediaToDownload = useMemo(() => {
    if (!selectedMessage) return null

    // Prefer the original attachment URL (kept for images and audio too), then
    // fall back to the rendered media URL. Optimistic rows point at local files
    // (`file:`/`content:`), which cannot be downloaded until they are uploaded.
    const isRemote = (url: string | undefined): url is string =>
      Boolean(
        url &&
        !url.startsWith("file:") &&
        !url.startsWith("content:") &&
        !url.startsWith("blob:") &&
        !url.startsWith("data:"),
      )

    if (selectedMessage.attachment && isRemote(selectedMessage.attachment.url)) {
      return {
        url: selectedMessage.attachment.url,
        fileName: selectedMessage.attachment.fileName,
        mimeType: selectedMessage.attachment.mimeType,
      }
    }
    if (isRemote(selectedMessage.image?.url)) {
      return {
        url: selectedMessage.image.url,
        fileName: `photo-${selectedMessage.uid}.jpg`,
        mimeType: "image/jpeg",
      }
    }
    if (isRemote(selectedMessage.video?.url)) {
      return {
        url: selectedMessage.video.url,
        fileName: `video-${selectedMessage.uid}.mp4`,
        mimeType: "video/mp4",
      }
    }
    if (isRemote(selectedMessage.voice?.url)) {
      return {
        url: selectedMessage.voice.url,
        fileName: `voice-${selectedMessage.uid}.m4a`,
        mimeType: "audio/mp4",
      }
    }
    return null
  }, [selectedMessage])

  const selectMessage = useCallback(
    (message: ChatMessage) => {
      // Tap or long-press toggles membership; long-press on the first message
      // opens the selection bar (edit window is measured from then).
      if (selectedIds.has(message.uid)) {
        const next = new Set(selectedIds)
        next.delete(message.uid)
        setSelectedMessages((current) => {
          const copy = new Map(current)
          copy.delete(message.uid)
          return copy
        })
        setSelectedIds(next)
        if (next.size === 0) setSelectedAt(null)
        return
      }

      if (selectedIds.size >= MAX_MESSAGE_SELECTION) {
        toast({
          title: "Limit reached",
          description: `You can select up to ${MAX_MESSAGE_SELECTION} messages.`,
        })
        return
      }

      if (selectedIds.size === 0) setSelectedAt(Date.now())
      setSelectedMessages((current) => new Map(current).set(message.uid, message))
      setSelectedIds(new Set(selectedIds).add(message.uid))
    },
    [selectedIds, toast],
  )

  const clearSelection = useCallback(() => {
    // Bail out with the same references when nothing is selected, so the
    // focus-time cleanup below never causes a pointless re-render.
    setSelectedMessages(new Map())
    setSelectedIds((current) => (current.size > 0 ? new Set() : current))
    setSelectedAt((current) => (current !== null ? null : current))
  }, [])

  // Returning to this screen (e.g. from the forward picker) drops the
  // multi-selection so the header is shown instead of the actions bar.
  useFocusEffect(
    useCallback(() => {
      clearSelection()
    }, [clearSelection]),
  )

  const canCopy = Boolean(selectedMessage?.text?.trim())
  const canDownload = mediaToDownload !== null

  const copySelected = useCallback(() => {
    const text = selectedMessage?.text
    if (!text) return
    clearSelection()
    void Clipboard.setStringAsync(text)
      .then(() => toast({ title: "Copied", description: "Message copied to clipboard." }))
      .catch(() => toast({ title: "Could not copy", variant: "destructive" }))
  }, [clearSelection, selectedMessage, toast])

  const downloadSelected = useCallback(() => {
    if (!mediaToDownload) return
    clearSelection()
    void download(mediaToDownload).then((outcome) => {
      if (outcome === "saved") {
        toast({ title: "Downloaded", description: `${mediaToDownload.fileName} saved` })
      } else if (outcome === "error") {
        toast({ title: "Could not download", variant: "destructive" })
      }
    })
  }, [clearSelection, download, mediaToDownload, toast])

  // Multi-select delete: allowed only when every selected message is deletable
  // and the batch is within the cap. Uses the selection snapshot so messages
  // that scrolled out of the render window are still considered.
  const deletableMessages = useMemo(() => {
    if (selectedAt === null) return [] as ChatMessage[]
    return [...selectedIds]
      .map((uid) => selectedMessages.get(uid))
      .filter(
        (message): message is ChatMessage =>
          !!message &&
          message.isMine &&
          !message.isDeleted &&
          !message.isSystem &&
          message.status !== "failed" &&
          selectedAt - message.createdAt <= MESSAGE_ACTION_WINDOW_MS,
      )
  }, [selectedIds, selectedAt, selectedMessages])
  const canDeleteSelection =
    selectedIds.size > 0 &&
    selectedIds.size <= MAX_DELETE_BATCH &&
    deletableMessages.length === selectedIds.size

  const toggleStar = useCallback(() => {
    if (!user?.userId) return
    const next = !isStarred
    void (
      next
        ? starCachedConversation(db, user.userId, conversationId)
        : unstarCachedConversation(db, user.userId, conversationId)
    ).catch(() => toast({ title: "Could not update chat", variant: "destructive" }))
  }, [conversationId, db, isStarred, toast, user])

  const toggleMessageStar = useCallback(() => {
    if (!selectedMessage) return
    clearSelection()
    const next = !isMessageStarred
    void (
      next ? pinCachedMessage(db, selectedMessage.uid) : unpinCachedMessage(db, selectedMessage.uid)
    )
      .then(() => toast({ title: next ? "Message pinned" : "Message unpinned" }))
      .catch(() => toast({ title: "Could not update message", variant: "destructive" }))
  }, [clearSelection, db, isMessageStarred, selectedMessage, toast])

  const forwardSelected = useCallback(() => {
    router.push({
      pathname: "/forward",
      params: {
        ids: JSON.stringify([...selectedIds]),
        conversationId: conversationId,
      },
    })
  }, [selectedIds, conversationId])

  // Presence + last activity for the header, refreshed when the screen gains focus.
  useFocusEffect(
    useCallback(() => {
      if (!peerId || !online) return
      let cancelled = false

      void usersApi
        .getProfiles([peerId])
        .then(([profile]) => {
          if (cancelled || !profile) return

          // A status event may have arrived while `/profiles` was in flight;
          // keep the live values instead of overwriting them with the snapshot.
          const nextStatus = livePeerStatusRef.current ?? profile.status
          const nextLastActiveAt = livePeerLastActiveAtRef.current ?? profile.lastActiveAt
          setPeerPresence({
            status: nextStatus,
            lastActiveAt: nextLastActiveAt,
            username: profile.username,
          })
          void cacheProfiles(db, [
            {
              ...profile,
              status: nextStatus,
              ...(livePeerLastActiveAtRef.current !== null
                ? { lastActiveAt: nextLastActiveAt }
                : {}),
            },
          ]).catch((error) => {
            console.warn("[db] failed to cache peer profile", error)
          })
        })
        .catch(() => undefined)

      return () => {
        cancelled = true
      }
    }, [db, livePeerLastActiveAtRef, livePeerStatusRef, online, peerId]),
  )

  const openMedia = useCallback((id: string) => {
    const index = mediaRef.current.findIndex((item) => item.id === id)
    if (index >= 0) setViewerIndex(index)
  }, [])

  /** Swiping right on a bubble starts a reply to that message. */
  const startReply = useCallback((message: ChatMessage) => {
    setReplyTarget(message)
  }, [])

  const renderItem = useCallback<ListRenderItem<ChatMessage>>(
    ({ item }) => {
      const bubble = (
        <MessageBubble
          message={item}
          onPress={
            selectionActive && !item.isSystem && !item.isDeleted && item.status !== "failed"
              ? () => selectMessage(item)
              : undefined
          }
          onSelect={
            !item.isSystem && !item.isDeleted && item.status !== "failed"
              ? () => selectMessage(item)
              : undefined
          }
          onRetry={item.status === "failed" ? () => retry(item) : undefined}
          onOpenMedia={openMedia}
          onReplyTap={jumpTo}
          highlighted={highlightUid === item.uid}
        />
      )

      const separator = dateSeparators.get(item.uid)

      const replyable =
        !item.isSystem &&
        !item.isDeleted &&
        item.status !== "failed" &&
        !item.uid.startsWith("optimistic-")

      return (
        <View
          style={[styles.row, selectedIds.has(item.uid) && { backgroundColor: colors.secondary }]}
        >
          {separator ? (
            <View className="items-center py-2">
              <View className="rounded-full bg-secondary px-3 py-1">
                <Text variant="small" className="font-normal text-muted-foreground">
                  {separator}
                </Text>
              </View>
            </View>
          ) : null}

          {replyable ? (
            <SwipeToReply enabled={!selectionActive} onReply={() => startReply(item)}>
              {bubble}
            </SwipeToReply>
          ) : (
            bubble
          )}
        </View>
      )
    },
    [
      colors.secondary,
      highlightUid,
      jumpTo,
      openMedia,
      retry,
      selectMessage,
      selectedIds,
      selectionActive,
      startReply,
      dateSeparators,
    ],
  )

  const emptyState =
    status === "loading" ? (
      <ConversationLoading />
    ) : status === "error" ? (
      <View className="items-center justify-center px-8 py-16">
        <Text variant="large" className="text-center">
          Couldn&apos;t load messages
        </Text>
        <Text variant="muted" className="mt-1 text-center">
          {online
            ? "Check your connection and try again."
            : "You're offline. Messages will load when you reconnect."}
        </Text>
      </View>
    ) : (
      <ConversationEmpty conversationId={conversationId} name={name} />
    )

  return (
    <KeyboardAvoidingView
      className="flex-1"
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === "ios" ? 64 : 0}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} disabled={!Keyboard.isVisible()}>
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
          {/* Chat wallpaper behind the list (below the status bar); dimmed in
              dark mode like WhatsApp. */}
          <View
            className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden"
            style={{ top: insets.top }}
          >
            <ImageBackground
              source={require("../../../assets/files/chat_bg.jpg")}
              resizeMode="repeat"
              imageStyle={{ transform: [{ scale: 2.6 }] }}
              className={`h-full w-full ${dark ? "opacity-5" : "opacity-20"}`}
            />
          </View>

          {selectionActive ? (
            <MessageActions
              count={selectedCount}
              canCopy={canCopy}
              canDownload={canDownload}
              canEdit={canEdit}
              canDelete={canDeleteSelection}
              starred={isMessageStarred}
              onCopy={copySelected}
              onDownload={downloadSelected}
              onToggleStar={toggleMessageStar}
              onEdit={() => {
                setEditTarget(selectedMessage)
                clearSelection()
              }}
              onDelete={() => {
                if (selectedIds.size > 1) {
                  setDeleteBatch(deletableMessages)
                  clearSelection()
                } else {
                  setDeleteTarget(selectedMessage)
                  clearSelection()
                }
              }}
              onForward={forwardSelected}
              onCancel={clearSelection}
            />
          ) : (
            <ConversationHeader
              name={name}
              avatar={avatar}
              peerStatus={peerStatus}
              lastActiveAt={peerLastActiveAt}
              typing={peerTyping}
              onPressProfile={
                headerPeer
                  ? () => router.push(`/u/${encodeURIComponent(headerPeer.username)}`)
                  : undefined
              }
              starred={isStarred}
              onToggleStar={toggleStar}
              onViewStarred={() =>
                router.push({
                  pathname: "/conversation/starred",
                  params: { id: conversationId, name },
                })
              }
            />
          )}

          <FlashList
            ref={listRef}
            data={messages}
            renderItem={renderItem}
            onStartReached={loadOlder}
            onStartReachedThreshold={0.7}
            onEndReached={loadNewer}
            onEndReachedThreshold={0.3}
            keyExtractor={keyExtractor}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            maintainVisibleContentPosition={maintainVisibleContentPosition}
            onLoad={onLoad}
            onScroll={onScroll}
            scrollEventThrottle={32}
            ListHeaderComponent={
              messages.length > 0 ? (
                <ConversationListHeader
                  name={name}
                  avatar={avatar}
                  reachedStart={reachedStart}
                  loadingOlder={loadingOlder}
                  jumpActive={jumpActive}
                />
              ) : null
            }
            ListEmptyComponent={emptyState}
            ListFooterComponent={peerTyping ? <TypingBubble visible /> : null}
          />

          {awayFromBottom ? (
            <Pressable
              onPress={() => {
                if (jumpActive) exitJump()
                else scrollToBottom(true)
              }}
              accessibilityRole="button"
              accessibilityLabel="Jump to latest message"
              className="absolute bottom-24 end-4 h-10 w-10 items-center justify-center rounded-full border border-border bg-card shadow-md active:opacity-80"
            >
              <ChevronDown size={20} color={colors.foreground} />
            </Pressable>
          ) : null}

          {replyTarget ? (
            <ReplyPreview
              message={replyTarget}
              replyingTo={replyTarget.isMine ? "yourself" : name}
              onCancel={() => setReplyTarget(null)}
            />
          ) : null}

          <MessageComposer
            onSend={(text) => {
              const result = send(text, replyTarget?.uid)
              if (result !== false) {
                setReplyTarget(null)
                // The optimistic row is cached asynchronously; scroll once it
                // appears in the list instead of before it exists.
                scrollOnNextMessageRef.current = true
              }
              return result
            }}
            onSendMedia={(media) => {
              sendMedia(media, replyTarget?.uid)
              setReplyTarget(null)
              scrollOnNextMessageRef.current = true
            }}
            onSendAudio={(audio) => {
              sendAudio(audio, replyTarget?.uid)
              setReplyTarget(null)
              scrollOnNextMessageRef.current = true
            }}
            onTyping={notifyTyping}
          />

          {editTarget ? (
            <EditMessageDialog
              key={editTarget.uid}
              message={editTarget}
              onCancel={() => setEditTarget(null)}
              onSave={(text) => {
                editMessage(editTarget, text)
                setEditTarget(null)
              }}
            />
          ) : null}

          <AlertDialog
            open={deleteTarget !== null}
            onOpenChange={(open) => {
              if (!open) setDeleteTarget(null)
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this message?</AlertDialogTitle>
                <AlertDialogDescription>
                  It will be removed for everyone in this chat.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onPress={() => setDeleteTarget(null)}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive"
                  onPress={() => {
                    if (deleteTarget) deleteMessage(deleteTarget)
                    setDeleteTarget(null)
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog
            open={deleteBatch !== null}
            onOpenChange={(open) => {
              if (!open) setDeleteBatch(null)
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {deleteBatch?.length ?? 0} messages?</AlertDialogTitle>
                <AlertDialogDescription>
                  They will be removed for everyone in this chat.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onPress={() => setDeleteBatch(null)}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive"
                  onPress={() => {
                    if (deleteBatch) {
                      for (const message of deleteBatch) deleteMessage(message)
                    }
                    setDeleteBatch(null)
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <MediaViewer
            items={media}
            initialIndex={viewerIndex ?? 0}
            visible={viewerIndex !== null}
            onClose={() => setViewerIndex(null)}
          />
        </View>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  )
}
