import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useFocusEffect } from "expo-router"
import { and, eq, or, sql } from "drizzle-orm"
import { useLiveQuery } from "drizzle-orm/expo-sqlite"
import { File } from "expo-file-system"
import {
  getPeerUserId,
  MAX_MESSAGE_LENGTH,
  MESSAGE_ACTION_WINDOW_MS,
  type Message,
} from "@repo/types/schema"
import {
  MAX_MEDIA_FILE_SIZE,
  normalizeMediaContentType,
  type MessageTypingData,
  type TypingStatus,
} from "@repo/types/req"
import { useToast } from "@repo/ui"
import { conversationsApi, uploadMediaToBucket } from "@/api/conversations.api"
import { useMessagesApi } from "@/api/messages.api"
import { useRealtime } from "@/context/RealtimeContext"
import { playMessageFeedback, playMessageHaptic } from "@/lib/message-feedback"
import {
  cacheMessages,
  cacheOptimisticMessage,
  cachePeerRead,
  cacheServerMessage,
  conversationPreview,
  failPendingMessage,
  findCachedMessage,
  markCachedMessageDeleted,
  removeCachedMessage,
  removeFailedMessages,
  restoreCachedMessage,
  updateCachedConversationLastMessage,
  updateCachedMessageBody,
  useLocalDb,
} from "@/db"
import {
  conversations as conversationsTable,
  messages as messagesTable,
  type CachedMessage,
} from "@/db/schema"
import { cachedRowToChatMessage } from "../lib/mappers"
import type { ChatMessage, PickedMedia } from "../types"
import type { RecordedAudio } from "./use-audio-recorder"

export type MessagesStatus = "loading" | "ready" | "error"

export interface UseConversationMessagesResult {
  messages: ChatMessage[]
  status: MessagesStatus
  /** True once a fetch proved no older messages exist on the server. */
  reachedStart: boolean
  loadingOlder: boolean
  /** Reveals the next older page from the local cache. */
  loadOlder: () => void
  /** Reveals the next newer page while in a reply jump window. */
  loadNewer: () => void
  /** Centers the conversation on a message (fetches ±25 around it). */
  jumpToMessage: (uid: string) => Promise<boolean>
  /** Leaves the reply jump window and returns to the newest message. */
  exitJump: () => void
  /** True while the render window is a fixed reply-jump range. */
  jumpActive: boolean
  send: (text: string, replyTo?: string) => boolean
  sendMedia: (media: PickedMedia, replyTo?: string) => void
  sendAudio: (
    audio: RecordedAudio & { fileName: string; mimeType: string },
    replyTo?: string,
  ) => void
  retry: (message: ChatMessage) => void
  peerTyping: boolean
  notifyTyping: (typing: boolean) => void
  editMessage: (message: ChatMessage, body: string) => void
  deleteMessage: (message: ChatMessage) => void
  dateSeparators: Map<string, string>
}

const PAGE_SIZE = 50

const RENDER_STEP = 50

/** Messages fetched on each side of a jump target when centering a reply. */
const JUMP_RADIUS = 25

/**
 * True when `ids` is a gap-free run adjacent to `boundary` in `direction`
 * (`after` → `boundary+1, +2, …`, `before` → `boundary-1, -2, …`). An internal
 * hole (e.g. `-1, -2, -4`) is not contiguous and must be fetched instead.
 */
function isContiguousRun(ids: number[], boundary: number, direction: "before" | "after"): boolean {
  if (ids.length === 0) return false
  const delta = direction === "after" ? 1 : -1
  return ids.every((id, index) => id === boundary + delta * (index + 1))
}

/** Local-calendar day key, DST-safe (no millisecond arithmetic). */
function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

/** "Today" / "Yesterday" / "Monday, 3 March" (year only when not this year). */
function formatDateSeparator(date: Date): string {
  const now = new Date()
  if (dayKey(date) === dayKey(now)) return "Today"
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (dayKey(date) === dayKey(yesterday)) return "Yesterday"

  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
}

const DELIVERY_TIMEOUT_MS = 10_000

const RECENT_FETCH_WINDOW_MS = 3_000

const newClientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

function mediaObjectUrl(origin: string, key: string): string {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/")
  return `${origin}/${encodedKey}`
}

async function removeLocalMediaFile(uri: string): Promise<void> {
  if (!uri.startsWith("file:")) return
  try {
    const file = new File(uri)
    if (file.exists) file.delete()
  } catch (error) {
    console.warn("[media] failed to delete local file", { uri, error })
  }
}

export function useConversationMessages(
  conversationId: string,
  currentUserId: string | null,
): UseConversationMessagesResult {
  const { api, subscribeToMessages } = useMessagesApi(conversationId, currentUserId)
  const { toast } = useToast()
  const { db } = useLocalDb()
  const { online, reconnectVersion } = useRealtime()

  const [fetchStatus, setFetchStatus] = useState<MessagesStatus>("loading")
  /**
   * Whether the first page fetch returned zero messages. `null` while that
   * fetch is still in flight; `false` while the fetched rows have not yet been
   * delivered by the live query (keeps the spinner on screen instead of
   * flashing the empty greeting for a frame).
   */
  const [initialPageEmpty, setInitialPageEmpty] = useState<boolean | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  /** Number of newest messages rendered; grows as older pages are revealed. */
  const [visibleCount, setVisibleCount] = useState(RENDER_STEP)
  /** True once a partial/empty fetch page proves the true start is fully cached. */
  const [reachedStart, setReachedStart] = useState(false)
  /**
   * When set, the render window is this fixed messageId range (a reply jump)
   * instead of the newest-N suffix; older/newer are paged from either end.
   */
  const [jumpWindow, setJumpWindow] = useState<{ min: number; max: number } | null>(null)
  /** No more older/newer messages exist from the current jump window. */
  const jumpBeforeExhaustedRef = useRef(false)
  const jumpAfterExhaustedRef = useRef(false)

  const cursorRef = useRef<string | undefined>(undefined)
  const loadingOlderRef = useRef(false)
  /**
   * Oldest messageId of a partial page that proved the true start; the
   * `reachedStart` flip is deferred until that row is actually rendered so the
   * beginning-of-conversation header never flashes a frame ahead of the list.
   * `oldestId: null` marks an empty page (nothing to wait for).
   */
  const pendingStartRef = useRef<{ conversationId: string; oldestId: string | null } | undefined>(
    undefined,
  )
  const activeRef = useRef(true)
  const handledReconnectRef = useRef(reconnectVersion)
  /**
   * Latest API handle in a ref, so fetch effects keyed on `fetchPage` are not
   * re-run when the api object identity changes (for example when the profile
   * finishes loading and `currentUserId` flips from null). That change used to
   * trigger a duplicate initial page fetch.
   */
  const apiRef = useRef(api)
  useEffect(() => {
    apiRef.current = api
  }, [api])
  /** Timestamp of the last successful page fetch. */
  const lastFetchAtRef = useRef(0)
  const [peerTyping, setPeerTyping] = useState(false)
  const typingSentRef = useRef(false)
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const peerTypingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Edit/delete are optimistic; a missing broadcast rolls them back. */
  const pendingMutations = useRef(
    new Map<string, { timer: ReturnType<typeof setTimeout>; rollback: () => void }>(),
  )
  const peerUserId = getPeerUserId(conversationId, currentUserId)!

  /** Highest message sequence we have already published as read. */
  const lastPublishedReadRef = useRef(0)

  /** Marks the conversation read up to `messageId` (only ever advances). */
  const publishRead = useCallback(
    (messageId: string) => {
      const seq = Number(messageId)
      if (!Number.isInteger(seq) || seq <= lastPublishedReadRef.current) return
      lastPublishedReadRef.current = seq
      void api.read(messageId).catch(() => undefined)
    },
    [api],
  )

  const jumpActive = jumpWindow !== null

  const { data: rows, error: liveError } = useLiveQuery(
    jumpWindow
      ? // Jump window: a fixed messageId range, ascending, optimistic rows last.
        db
          .select()
          .from(messagesTable)
          .where(
            and(
              eq(messagesTable.conversationId, conversationId),
              or(
                sql`${messagesTable.messageId} NOT GLOB '[0-9]*'`,
                and(
                  sql`${messagesTable.messageId} GLOB '[0-9]*'`,
                  sql`CAST(${messagesTable.messageId} AS INTEGER) >= ${jumpWindow.min}`,
                  sql`CAST(${messagesTable.messageId} AS INTEGER) <= ${jumpWindow.max}`,
                ),
              ),
            ),
          )
          .orderBy(
            sql`CASE WHEN ${messagesTable.messageId} GLOB '[0-9]*' THEN 0 ELSE 1 END ASC`,
            sql`CAST(${messagesTable.messageId} AS INTEGER) ASC`,
          )
      : db
          .select()
          .from(messagesTable)
          .where(eq(messagesTable.conversationId, conversationId))
          .orderBy(
            sql`CASE WHEN ${messagesTable.messageId} GLOB '[0-9]*' THEN 0 ELSE 1 END DESC`,
            sql`CAST(${messagesTable.messageId} AS INTEGER) DESC`,
          )
          .limit(visibleCount),
    [conversationId, visibleCount, jumpActive, jumpWindow?.min, jumpWindow?.max],
  )

  const ownerUserId = currentUserId ?? ""

  // The peer's read receipt, cached locally so blue ticks render straight from
  // SQLite (the live query re-runs when `cachePeerRead` writes it).
  const peerReadQuery = useMemo(
    () =>
      db
        .select({ lastPeerReadId: conversationsTable.lastPeerReadId })
        .from(conversationsTable)
        .where(
          and(
            eq(conversationsTable.ownerUserId, ownerUserId),
            eq(conversationsTable.conversationId, conversationId),
          ),
        )
        .limit(1),
    [db, ownerUserId, conversationId],
  )
  const { data: peerReadRows } = useLiveQuery(peerReadQuery, [peerReadQuery])
  const peerLastReadId = peerReadRows[0]?.lastPeerReadId ?? null

  // Latest peer read id, mirrored from the live query for the monotonic guard.
  const lastPeerReadIdRef = useRef<string | null>(null)
  useEffect(() => {
    lastPeerReadIdRef.current = peerLastReadId
  }, [peerLastReadId])

  const messages = useMemo(() => {
    const ordered = jumpActive ? rows : [...rows].reverse()
    return ordered
      .filter((row) => row.conversationId === conversationId)
      .map((row) => {
        const message = cachedRowToChatMessage(row, currentUserId)
        // Acknowledged own messages: grey double tick, or blue once the peer
        // has read up to (or past) this message.
        if (message.isMine && message.status === "sent") {
          const seq = Number(message.messageId)
          const peerSeq = Number(peerLastReadId)
          message.status =
            Number.isInteger(seq) && Number.isInteger(peerSeq) && seq <= peerSeq
              ? "read"
              : "delivered"
        }
        return message
      })
  }, [rows, conversationId, currentUserId, jumpActive, peerLastReadId])

  /**
   * uid → label for the first message of each local day, so the list can draw
   * "Today" / "Yesterday" / "Monday, 3 March" separators between days. Kept out
   * of `messages` so jump indices and paging stay aligned.
   */
  const dateSeparators = useMemo(() => {
    const map = new Map<string, string>()
    let lastDay: string | null = null
    for (const message of messages) {
      const date = new Date(message.createdAt)
      const key = dayKey(date)
      if (key === lastDay) continue
      lastDay = key
      map.set(message.uid, formatDateSeparator(date))
    }
    return map
  }, [messages])

  // Offline is not an error state: cached rows still render, and an empty
  // cache falls through to the default empty screen instead of a failure.
  // While the initial load is still in flight NetInfo may flap offline at
  // startup (`isInternetReachable` is briefly null), so keep showing the
  // loading spinner instead of flashing the empty greeting for a frame.
  const status: MessagesStatus =
    messages.length > 0
      ? "ready"
      : // The initial page had rows but the live query has not delivered them
        // yet: stay on the spinner, never flash the empty state.
        initialPageEmpty === false
        ? "loading"
        : !online && fetchStatus !== "loading"
          ? "ready"
          : liveError
            ? "error"
            : fetchStatus

  useFocusEffect(
    useCallback(() => {
      void removeFailedMessages(db, conversationId).catch((error) => {
        console.warn("[db] failed to prune failed messages", error)
      })
    }, [conversationId, db]),
  )

  const [loadedConversationId, setLoadedConversationId] = useState(conversationId)
  if (loadedConversationId !== conversationId) {
    setLoadedConversationId(conversationId)
    setFetchStatus("loading")
    setVisibleCount(RENDER_STEP)
    setReachedStart(false)
    setLoadingOlder(false)
    setInitialPageEmpty(null)
    setJumpWindow(null)
  }

  useEffect(() => {
    const pending = pendingStartRef.current
    if (pending === undefined) return
    if (pending.conversationId !== conversationId) {
      pendingStartRef.current = undefined
      return
    }
    if (
      pending.oldestId === null ||
      messages.some((message) => message.messageId === pending.oldestId)
    ) {
      pendingStartRef.current = undefined
      setReachedStart(true)
    }
  }, [conversationId, messages])

  const settleMutation = useCallback((id: string) => {
    const pending = pendingMutations.current.get(id)
    if (!pending) return
    clearTimeout(pending.timer)
    pendingMutations.current.delete(id)
  }, [])

  const trackMutation = useCallback(
    (id: string, rollback: () => void) => {
      settleMutation(id)
      const timer = setTimeout(() => {
        pendingMutations.current.delete(id)
        rollback()
        toast({ title: "Could not update the message", variant: "destructive" })
      }, DELIVERY_TIMEOUT_MS)
      pendingMutations.current.set(id, { timer, rollback })
    },
    [settleMutation, toast],
  )

  /** Fails the optimistic row if its `clientId` never comes back from the channel. */
  const watchDelivery = useCallback(
    (clientId: string) => {
      setTimeout(() => {
        playMessageHaptic("error")
        void failPendingMessage(db, clientId).catch((error) => {
          console.warn("[db] failed to mark message failed", error)
        })
      }, DELIVERY_TIMEOUT_MS)
    },
    [db],
  )

  const upsertServerMessage = useCallback(
    (message: Message, clientId?: string) => {
      if (message.conversationId !== conversationId) return
      settleMutation(message.uid)
      void cacheServerMessage(db, message, clientId).catch((error) => {
        console.warn("[db] failed to cache message", error)
      })

      if (currentUserId) {
        void updateCachedConversationLastMessage(db, {
          ownerUserId: currentUserId,
          conversationId: message.conversationId,
          lastMessageId: message.messageId,
          lastMessagePreview: conversationPreview(message),
          lastMessageAt: message.editedAt ?? message.createdAt,
        }).catch((error) => {
          console.warn("[db] failed to update conversation last message", error)
        })
      }
    },
    [conversationId, currentUserId, db, settleMutation],
  )

  const fetchPage = useCallback(
    (cursor: string | undefined, limit: number, filter?: "before" | "after") =>
      apiRef.current.list({
        conversationId,
        ...(cursor ? { cursor } : {}),
        limit,
        ...(filter ? { filter } : {}),
      }),
    [conversationId],
  )

  /**
   * Cached numeric ids strictly beyond `boundary` in `direction`, ordered
   * outward (`after` → ascending, `before` → descending), up to `step`.
   * Shared by `loadOlder` and `loadNewer` to decide between revealing cached
   * rows locally and fetching from the network.
   */
  const nextCachedIds = useCallback(
    async (boundary: number, direction: "before" | "after", step: number): Promise<number[]> => {
      const isAfter = direction === "after"
      const rows = await db
        .select({ messageId: messagesTable.messageId })
        .from(messagesTable)
        .where(
          and(
            eq(messagesTable.conversationId, conversationId),
            sql`${messagesTable.messageId} GLOB '[0-9]*'`,
            isAfter
              ? sql`CAST(${messagesTable.messageId} AS INTEGER) > ${boundary}`
              : sql`CAST(${messagesTable.messageId} AS INTEGER) < ${boundary}`,
          ),
        )
        .orderBy(
          isAfter
            ? sql`CAST(${messagesTable.messageId} AS INTEGER) ASC`
            : sql`CAST(${messagesTable.messageId} AS INTEGER) DESC`,
        )
        .limit(step)
      return rows.map((row) => Number(row.messageId))
    },
    [conversationId, db],
  )

  useEffect(() => {
    if (!conversationId) return

    let cancelled = false
    cursorRef.current = undefined
    loadingOlderRef.current = false
    // Mark the attempt up front so the channel-ready reconnect bump that can
    // arrive while this fetch is in flight is absorbed by the reconnect effect
    // instead of firing a duplicate page-1 request.
    lastFetchAtRef.current = Date.now()

    void (async () => {
      try {
        const page = await fetchPage(undefined, PAGE_SIZE)
        if (cancelled) return
        lastFetchAtRef.current = Date.now()
        await cacheMessages(db, page.messages)
        cursorRef.current = page.nextCursor
        setReachedStart(!page.nextCursor)
        setInitialPageEmpty(page.messages.length === 0)
        setFetchStatus("ready")

        // Opening the conversation marks it read up to the newest message.
        const newest = page.messages[0]?.messageId
        if (newest) publishRead(newest)

        // Fetch the peer's read receipt so the sender's blue ticks are correct
        // on open, and cache it (the live query then updates the ticks).
        if (currentUserId) {
          void conversationsApi
            .getPeerRead({ conversationId })
            .then((res) => {
              // Never regress a live receipt with a stale initial response.
              const newSeq = Number(res.lastReadId ?? 0)
              const currentSeq = Number(lastPeerReadIdRef.current ?? 0)
              if (newSeq <= currentSeq) return
              return cachePeerRead(db, {
                ownerUserId: currentUserId,
                conversationId,
                lastReadId: res.lastReadId,
                lastReadAt: res.lastReadAt,
              })
            })
            .catch(() => undefined)
        }
      } catch {
        if (!cancelled) setFetchStatus("error")
      }
    })()

    return () => {
      cancelled = true
    }
  }, [conversationId, currentUserId, db, fetchPage, publishRead])

  useEffect(() => {
    if (reconnectVersion === handledReconnectRef.current) return
    handledReconnectRef.current = reconnectVersion

    // The first channel-ready bump arrives right after the initial page fetch;
    // absorbing it keeps opening a conversation to a single request. A real
    // reconnect always happens later than this window.
    if (Date.now() - lastFetchAtRef.current < RECENT_FETCH_WINDOW_MS) return

    let cancelled = false
    void (async () => {
      try {
        const page = await fetchPage(undefined, PAGE_SIZE)
        if (cancelled || !activeRef.current) return

        lastFetchAtRef.current = Date.now()
        await cacheMessages(db, page.messages)
        if (!cursorRef.current) {
          cursorRef.current = page.nextCursor
        }
        setReachedStart(!page.nextCursor)
        setFetchStatus("ready")
      } catch {
        // Cached rows remain; the next reconnect retries.
      }
    })()

    return () => {
      cancelled = true
    }
  }, [db, fetchPage, reconnectVersion])

  const setTyping = useCallback(
    (next: TypingStatus) => {
      void api.typing(next).catch(() => undefined)
    },
    [api],
  )

  /** Sends STOP immediately when the composer is cleared or loses text. */
  const stopTyping = useCallback(() => {
    if (typingStopTimer.current) {
      clearTimeout(typingStopTimer.current)
      typingStopTimer.current = null
    }
    if (typingSentRef.current) {
      typingSentRef.current = false
      setTyping("STOP")
    }
  }, [setTyping])

  /** START once, then a STOP after 4s without a keystroke; STOP on empty. */
  const notifyTyping = useCallback(
    (typing: boolean) => {
      if (!typing) {
        stopTyping()
        return
      }

      if (!typingSentRef.current) {
        typingSentRef.current = true
        setTyping("START")
      }

      if (typingStopTimer.current) clearTimeout(typingStopTimer.current)
      typingStopTimer.current = setTimeout(() => {
        typingSentRef.current = false
        setTyping("STOP")
      }, 4_000)
    },
    [setTyping, stopTyping],
  )

  const handlePeerTyping = useCallback(
    (event: MessageTypingData) => {
      if (event.userId === currentUserId) return

      if (peerTypingTimer.current) {
        clearTimeout(peerTypingTimer.current)
        peerTypingTimer.current = null
      }

      if (event.status === "STOP") {
        setPeerTyping(false)
        return
      }

      setPeerTyping(true)
      peerTypingTimer.current = setTimeout(() => setPeerTyping(false), 4_000)
    },
    [currentUserId],
  )

  useFocusEffect(
    useCallback(
      () =>
        subscribeToMessages({
          onCreated: (message, clientId) => {
            // Only a genuinely new message from the peer vibrates/sounds and
            // marks the conversation as read up to it; AppSync does not
            // redeliver events, so no dedupe is needed.
            if (currentUserId && message.senderId !== currentUserId) {
              playMessageFeedback("received")
              publishRead(message.messageId)
            }
            upsertServerMessage(message, clientId)
          },
          onUpdated: upsertServerMessage,
          onDeleted: (event) => {
            if (event.conversationId !== conversationId) return
            settleMutation(event.uid)
            void markCachedMessageDeleted(db, event.uid).catch((error) => {
              console.warn("[db] failed to remove cached message", error)
            })

            // The deletion is the conversation's latest activity.
            if (currentUserId) {
              void updateCachedConversationLastMessage(db, {
                ownerUserId: currentUserId,
                conversationId: event.conversationId,
                lastMessageId: event.messageId,
                lastMessagePreview: "Message deleted",
                lastMessageAt: Date.now(),
              }).catch((error) => {
                console.warn("[db] failed to update conversation last message", error)
              })
            }
          },
          onTyping: handlePeerTyping,
          onRead: (event) => {
            // Ignore our own echo; only the peer's read advances the ticks.
            if (!currentUserId || event.userId === currentUserId) return
            const seq = Number(event.messageId)
            const current = Number(lastPeerReadIdRef.current ?? 0)
            if (!Number.isInteger(seq) || seq <= current) return

            lastPeerReadIdRef.current = event.messageId
            void cachePeerRead(db, {
              ownerUserId: currentUserId,
              conversationId,
              lastReadId: event.messageId,
              lastReadAt: Date.now(),
            }).catch((error) => {
              console.warn("[db] failed to cache peer read", error)
            })
          },
        }),
      [
        currentUserId,
        db,
        conversationId,
        handlePeerTyping,
        publishRead,
        settleMutation,
        subscribeToMessages,
        upsertServerMessage,
      ],
    ),
  )

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
    }
  }, [])

  useEffect(() => {
    const pending = pendingMutations.current
    return () => {
      stopTyping()
      for (const mutation of pending.values()) clearTimeout(mutation.timer)
      pending.clear()
    }
  }, [stopTyping])

  const loadOlder = useCallback(() => {
    if (loadingOlderRef.current) return
    loadingOlderRef.current = true

    void (async () => {
      try {
        // Jump window: reveal cached older rows, or fetch past the window's top.
        if (jumpWindow) {
          if (jumpBeforeExhaustedRef.current) return

          const ids = await nextCachedIds(jumpWindow.min, "before", RENDER_STEP).catch(
            () => [] as number[],
          )
          // Gap-free adjacent run → reveal it. Offline we also reveal any
          // cached rows so local history stays browsable without the network.
          if (isContiguousRun(ids, jumpWindow.min, "before") || (!online && ids.length > 0)) {
            setJumpWindow((window) =>
              window ? { min: ids[ids.length - 1], max: window.max } : window,
            )
            return
          }
          // Offline with nothing cached (or a hole we cannot fill): stop here.
          if (!online) return

          setLoadingOlder(true)
          try {
            const page = await fetchPage(String(jumpWindow.min), PAGE_SIZE, "before")
            if (!activeRef.current) return
            lastFetchAtRef.current = Date.now()
            await cacheMessages(db, page.messages)
            if (!page.nextCursor) jumpBeforeExhaustedRef.current = true
            const oldest = page.messages.at(-1)?.messageId
            if (oldest) {
              setJumpWindow((window) =>
                window ? { min: Math.min(window.min, Number(oldest)), max: window.max } : window,
              )
            }
          } catch {
            // Keep the window; the next scroll retries.
          } finally {
            setLoadingOlder(false)
          }
          return
        }

        // Oldest rendered row; optimistic rows are non-numeric and sort last,
        // so the top of the ascending list is a numeric sequence id.
        const top = messages.find((message) => /^\d+$/.test(message.messageId))
        const lowestId = top ? Number(top.messageId) : NaN
        if (!Number.isFinite(lowestId)) return

        // 1. Next RENDER_STEP older cached ids, newest first (numeric only).
        const olderIds = await nextCachedIds(lowestId, "before", RENDER_STEP).catch(
          () => [] as number[],
        )
        // A gap-free run starting right below the oldest rendered id. A short
        // run at the cache boundary is still contiguous and revealable.
        const contiguous =
          olderIds.length > 0 && olderIds.every((id, index) => id === lowestId - 1 - index)

        // Offline we cannot fill gaps, so reveal whatever is cached. This is
        // what lets an offline user scroll their whole local history even when
        // the cache has holes or the older run is shorter than RENDER_STEP.
        if (!online) {
          if (olderIds.length > 0 || reachedStart) {
            setVisibleCount((count) => count + RENDER_STEP)
          }
          return
        }

        // 2. Gap-free cached run — or the true start already reached, in which
        // case the remaining holes are server-side gaps: reveal locally.
        if (contiguous || reachedStart) {
          setVisibleCount((count) => count + RENDER_STEP)
          return
        }

        // 3. Gap or cache boundary: fetch the page strictly older than the
        // oldest rendered message, cache it, and reveal the next step.
        setLoadingOlder(true)
        try {
          const page = await fetchPage(String(lowestId), PAGE_SIZE)
          if (!activeRef.current) return
          lastFetchAtRef.current = Date.now()
          await cacheMessages(db, page.messages)
          if (!page.nextCursor) {
            // Defer the flip: wait until the fetched rows have rendered.
            pendingStartRef.current = {
              conversationId,
              oldestId: page.messages.at(-1)?.messageId ?? null,
            }
          }
          setVisibleCount((count) => count + RENDER_STEP)
        } catch {
          // Keep the current state so the next scroll retries the same page.
        } finally {
          setLoadingOlder(false)
        }
      } finally {
        loadingOlderRef.current = false
      }
    })()
  }, [conversationId, db, fetchPage, messages, nextCachedIds, reachedStart, jumpWindow, online])

  /**
   * Centers the conversation on the message with `uid`: resolves its sequence,
   * fetches `JUMP_RADIUS` messages on each side, caches them, and replaces the
   * render window with that range. Returns false when the message is gone
   * (404 / TTL-expired). The screen positions the list (no scroll animation)
   * once the target appears in the replaced window.
   */
  const jumpToMessage = useCallback(
    async (uid: string): Promise<boolean> => {
      // A fresh jump resets directional exhaustion.
      jumpBeforeExhaustedRef.current = false
      jumpAfterExhaustedRef.current = false

      // Resolve the target's sequence: cached row first, then the API.
      let sequence: number | null = null
      try {
        const rows = await db
          .select({ messageId: messagesTable.messageId })
          .from(messagesTable)
          .where(eq(messagesTable.uid, uid))
          .limit(1)
        const id = rows[0] ? Number(rows[0].messageId) : NaN
        if (Number.isInteger(id) && id >= 1) sequence = id
      } catch {
        // Cache read failed; resolve from the network below.
      }

      // Not cached: fetch the single message; it is cached together with the
      // surrounding pages below (one write, so the live query does not flicker).
      let targetMessage: Message | null = null
      if (sequence === null) {
        try {
          targetMessage = await conversationsApi.getMessage({ conversationId, uid })
          const id = Number(targetMessage.messageId)
          sequence = Number.isInteger(id) && id >= 1 ? id : null
        } catch {
          return false
        }
      }
      if (sequence === null) return false

      // Check what's already cached contiguously on each side, so a jump into
      // already-loaded history never re-fetches.
      const [cachedBefore, cachedAfter] = await Promise.all([
        nextCachedIds(sequence, "before", JUMP_RADIUS).catch(() => [] as number[]),
        nextCachedIds(sequence, "after", JUMP_RADIUS).catch(() => [] as number[]),
      ])
      const hasBefore = isContiguousRun(cachedBefore, sequence, "before")
      const hasAfter = isContiguousRun(cachedAfter, sequence, "after")

      // Fetch only the sides that are not already cached contiguously.
      const [before, after] = await Promise.all([
        hasBefore
          ? null
          : fetchPage(String(sequence), JUMP_RADIUS, "before").catch((error) => {
              console.warn("[messages] failed to fetch before page for jump", error)
              return null
            }),
        hasAfter
          ? null
          : fetchPage(String(sequence), JUMP_RADIUS, "after").catch((error) => {
              console.warn("[messages] failed to fetch after page for jump", error)
              return null
            }),
      ])

      // One combined cache write (target + fetched pages) so the live query only
      // re-runs once instead of flickering through several intermediate rows.
      const batch: Message[] = [
        ...(targetMessage ? [targetMessage] : []),
        ...(before?.messages ?? []),
        ...(after?.messages ?? []),
      ]
      if (batch.length > 0) {
        await cacheMessages(db, batch).catch(() => undefined)
      }

      let min = hasBefore ? cachedBefore[cachedBefore.length - 1] : sequence
      let max = hasAfter ? cachedAfter[cachedAfter.length - 1] : sequence
      for (const message of batch) {
        const id = Number(message.messageId)
        if (Number.isInteger(id) && id >= 1) {
          min = Math.min(min, id)
          max = Math.max(max, id)
        }
      }

      setJumpWindow({ min, max })
      return true
    },
    [conversationId, db, fetchPage, nextCachedIds],
  )

  /** Pages newer than the jump window's bottom (onEndReached). */
  const loadNewer = useCallback(() => {
    if (loadingOlderRef.current || !jumpWindow) return
    if (jumpAfterExhaustedRef.current) return
    loadingOlderRef.current = true

    void (async () => {
      try {
        const ids = await nextCachedIds(jumpWindow.max, "after", RENDER_STEP).catch(
          () => [] as number[],
        )
        // Gap-free adjacent run → reveal it. Offline we reveal any cached rows
        // so the newer side of a jump stays browsable without the network.
        if (isContiguousRun(ids, jumpWindow.max, "after") || (!online && ids.length > 0)) {
          setJumpWindow((window) =>
            window ? { min: window.min, max: ids[ids.length - 1] } : window,
          )
          return
        }
        // Offline with nothing cached (or a hole we cannot fill): stop here.
        if (!online) return

        setLoadingOlder(true)
        const page = await fetchPage(String(jumpWindow.max), PAGE_SIZE, "after")
        if (!activeRef.current) return
        lastFetchAtRef.current = Date.now()
        await cacheMessages(db, page.messages)
        if (!page.nextCursor) jumpAfterExhaustedRef.current = true
        const newest = page.messages.at(-1)?.messageId
        if (newest) {
          setJumpWindow((window) =>
            window ? { min: window.min, max: Math.max(window.max, Number(newest)) } : window,
          )
        }
      } catch {
        // Keep the window; the next scroll retries.
      } finally {
        setLoadingOlder(false)
        loadingOlderRef.current = false
      }
    })()
  }, [db, fetchPage, jumpWindow, nextCachedIds, online])

  /** Leaves jump mode and returns to the newest `RENDER_STEP` messages. */
  const exitJump = useCallback(() => {
    setJumpWindow(null)
    setVisibleCount(RENDER_STEP)
    jumpBeforeExhaustedRef.current = false
    jumpAfterExhaustedRef.current = false
  }, [])

  const send = useCallback(
    (text: string, replyTo?: string): boolean => {
      if (!text || !currentUserId) return false
      if (!online) {
        playMessageHaptic("warning")
        toast({
          title: "You're offline",
          description: "Connect to the internet to send messages.",
          variant: "destructive",
        })
        return false
      }

      if (jumpWindow) exitJump()
      playMessageFeedback("sent", false)
      const clientId = newClientId()
      const now = Date.now()
      const optimistic: Message = {
        uid: `optimistic-${clientId}`,
        messageId: `optimistic-${clientId}`,
        conversationId,
        senderId: currentUserId,
        type: "TEXT",
        body: text,
        createdAt: now,
        isForwarded: false,
        ...(replyTo ? { replyTo } : {}),
        peerId: peerUserId,
        version: 1,
      }
      stopTyping()

      void (async () => {
        try {
          await cacheOptimisticMessage(db, optimistic, clientId)
        } catch (error) {
          console.warn("[db] failed to cache outgoing message", error)
        }

        try {
          await api.send({
            conversationId,
            type: "TEXT",
            body: text,
            clientId,
            ...(replyTo ? { replyTo } : {}),
          })
          watchDelivery(clientId)
        } catch {
          playMessageHaptic("error")
          await failPendingMessage(db, clientId).catch((error) => {
            console.warn("[db] failed to mark message failed", error)
          })
        }
      })()

      return true
    },
    [
      api,
      conversationId,
      currentUserId,
      db,
      online,
      stopTyping,
      toast,
      watchDelivery,
      peerUserId,
      exitJump,
      jumpWindow,
    ],
  )

  const sendMedia = useCallback(
    (media: PickedMedia, replyTo?: string) => {
      if (!media || !currentUserId) return
      if (!online) {
        playMessageHaptic("warning")
        toast({
          title: "You're offline",
          description: "Connect to the internet to send files.",
          variant: "destructive",
        })
        return
      }

      if (jumpWindow) exitJump()
      playMessageFeedback("sent", false)
      const contentType = normalizeMediaContentType(media.fileName, media.mimeType)
      if (!contentType) {
        toast({ title: "File type not supported", variant: "destructive" })
        return
      }
      if (media.sizeBytes > MAX_MEDIA_FILE_SIZE) {
        toast({ title: "File is too large (max 100 MB)", variant: "destructive" })
        return
      }

      const sizeBytes = Math.max(media.sizeBytes, 1)
      const isImage = contentType.startsWith("image/")
      const clientId = newClientId()
      const now = Date.now()
      const optimistic: Message = {
        uid: `optimistic-${clientId}`,
        messageId: `optimistic-${clientId}`,
        conversationId,
        senderId: currentUserId,
        type: isImage ? "IMAGE" : "DOC",
        attachment: {
          url: media.uri,
          mimeType: contentType,
          sizeBytes,
          fileName: media.fileName,
        },
        createdAt: now,
        peerId: peerUserId,
        isForwarded: false,
        ...(replyTo ? { replyTo } : {}),
        version: 1,
      }

      void (async () => {
        try {
          await cacheOptimisticMessage(db, optimistic, clientId)
        } catch (error) {
          console.warn("[db] failed to cache outgoing media", error)
        }

        try {
          const presign = await conversationsApi.getMediaPresign({
            contentType,
            fileName: media.fileName,
            fileSize: sizeBytes,
            conversationId,
          })

          await uploadMediaToBucket({
            uploadUrl: presign.uploadUrl,
            fields: presign.fields,
            file: { uri: media.uri, name: media.fileName, type: contentType },
          })

          const url = mediaObjectUrl(new URL(presign.uploadUrl).origin, presign.key)
          await api.send({
            conversationId,
            type: isImage ? "IMAGE" : "DOC",
            attachment: {
              url,
              mimeType: contentType,
              sizeBytes,
              fileName: media.fileName,
            },
            clientId,
            ...(replyTo ? { replyTo } : {}),
          })
          await removeLocalMediaFile(media.uri)
          watchDelivery(clientId)
        } catch {
          playMessageHaptic("error")
          toast({ title: "Could not send the file", variant: "destructive" })
          await failPendingMessage(db, clientId).catch(() => undefined)
        }
      })()
    },
    [
      api,
      conversationId,
      currentUserId,
      db,
      online,
      toast,
      watchDelivery,
      peerUserId,
      exitJump,
      jumpWindow,
    ],
  )

  const sendAudio = useCallback(
    (audio: RecordedAudio & { fileName: string; mimeType: string }, replyTo?: string) => {
      if (!audio?.uri || !currentUserId) return
      if (!online) {
        playMessageHaptic("warning")
        toast({
          title: "You're offline",
          description: "Connect to the internet to send voice messages.",
          variant: "destructive",
        })
        return
      }

      const contentType = normalizeMediaContentType(audio.fileName, audio.mimeType)
      if (!contentType) {
        toast({ title: "Could not send the audio", variant: "destructive" })
        return
      }
      if (audio.sizeBytes > MAX_MEDIA_FILE_SIZE) {
        toast({ title: "Recording is too large (max 100 MB)", variant: "destructive" })
        return
      }

      const sizeBytes = Math.max(audio.sizeBytes, 1)
      if (jumpWindow) exitJump()
      playMessageFeedback("sent", false)
      const clientId = newClientId()
      const now = Date.now()
      const optimistic: Message = {
        uid: `optimistic-${clientId}`,
        messageId: `optimistic-${clientId}`,
        conversationId,
        senderId: currentUserId,
        type: "AUDIO",
        attachment: {
          url: audio.uri,
          mimeType: contentType,
          sizeBytes,
          fileName: audio.fileName,
          durationMs: audio.durationMs,
        },
        createdAt: now,
        peerId: peerUserId,
        isForwarded: false,
        ...(replyTo ? { replyTo } : {}),
        version: 1,
      }

      void (async () => {
        try {
          await cacheOptimisticMessage(db, optimistic, clientId)
        } catch (error) {
          console.warn("[db] failed to cache outgoing audio", error)
        }

        try {
          const presign = await conversationsApi.getMediaPresign({
            contentType,
            fileName: audio.fileName,
            fileSize: sizeBytes,
            conversationId,
          })

          await uploadMediaToBucket({
            uploadUrl: presign.uploadUrl,
            fields: presign.fields,
            file: { uri: audio.uri, name: audio.fileName, type: contentType },
          })

          const url = mediaObjectUrl(new URL(presign.uploadUrl).origin, presign.key)
          await api.send({
            conversationId,
            type: "AUDIO",
            attachment: {
              url,
              mimeType: contentType,
              sizeBytes,
              fileName: audio.fileName,
              durationMs: audio.durationMs,
            },
            clientId,
            ...(replyTo ? { replyTo } : {}),
          })
          await removeLocalMediaFile(audio.uri)
          watchDelivery(clientId)
        } catch {
          playMessageHaptic("error")
          toast({ title: "Could not send the audio", variant: "destructive" })
          await failPendingMessage(db, clientId).catch(() => undefined)
        }
      })()
    },
    [
      api,
      conversationId,
      currentUserId,
      db,
      online,
      toast,
      watchDelivery,
      peerUserId,
      exitJump,
      jumpWindow,
    ],
  )

  const retry = useCallback(
    (message: ChatMessage) => {
      const text = message.text
      if (message.type !== "TEXT" || !text) return
      if (!online) {
        playMessageHaptic("warning")
        toast({
          title: "You're offline",
          description: "Connect to the internet to send messages.",
          variant: "destructive",
        })
        return
      }

      if (jumpWindow) exitJump()
      playMessageFeedback("sent", false)
      const clientId = newClientId()
      const now = Date.now()
      const optimistic: Message = {
        uid: `optimistic-${clientId}`,
        messageId: `optimistic-${clientId}`,
        conversationId,
        senderId: message.senderId,
        type: "TEXT",
        body: text,
        createdAt: now,
        peerId: peerUserId,
        isForwarded: false,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        version: 1,
      }

      void (async () => {
        await removeCachedMessage(db, message.uid).catch((error) => {
          console.warn("[db] failed to replace failed message", error)
        })
        await cacheOptimisticMessage(db, optimistic, clientId).catch((error) => {
          console.warn("[db] failed to cache retried message", error)
        })

        try {
          await api.send({
            conversationId,
            type: "TEXT",
            body: text,
            clientId,
            ...(message.replyTo ? { replyTo: message.replyTo } : {}),
          })
          watchDelivery(clientId)
        } catch {
          playMessageHaptic("error")
          await failPendingMessage(db, clientId).catch(() => undefined)
        }
      })()
    },
    [api, conversationId, db, online, toast, watchDelivery, peerUserId, exitJump, jumpWindow],
  )

  const editMessage = useCallback(
    (message: ChatMessage, body: string) => {
      const text = body.trim()
      if (!text || text === message.text || text.length > MAX_MESSAGE_LENGTH) return
      if (!online) {
        playMessageHaptic("warning")
        toast({
          title: "You're offline",
          description: "Connect to the internet to edit messages.",
          variant: "destructive",
        })
        return
      }
      if (Date.now() - message.createdAt > MESSAGE_ACTION_WINDOW_MS) {
        playMessageHaptic("warning")
        toast({
          title: "Edit window expired",
          description: "Messages can only be edited within 15 minutes of sending.",
          variant: "destructive",
        })
        return
      }

      const previous = message.text ?? null
      trackMutation(message.uid, () => {
        void updateCachedMessageBody(db, message.uid, previous).catch((error) => {
          console.warn("[db] failed to roll back message edit", error)
        })
      })

      void updateCachedMessageBody(db, message.uid, text).catch((error) => {
        console.warn("[db] failed to edit message", error)
      })

      void api
        .edit({ conversationId, uid: message.uid, body: text, clientId: newClientId() })
        .catch(() => {
          if (!pendingMutations.current.has(message.uid)) return
          playMessageHaptic("error")
          settleMutation(message.uid)
          void updateCachedMessageBody(db, message.uid, previous).catch(() => undefined)
          toast({ title: "Could not edit the message", variant: "destructive" })
        })
    },
    [api, conversationId, db, online, settleMutation, toast, trackMutation],
  )

  const deleteMessage = useCallback(
    (message: ChatMessage) => {
      if (!online) {
        playMessageHaptic("warning")
        toast({
          title: "You're offline",
          description: "Connect to the internet to delete messages.",
          variant: "destructive",
        })
        return
      }
      if (Date.now() - message.createdAt > MESSAGE_ACTION_WINDOW_MS) {
        playMessageHaptic("warning")
        toast({
          title: "Delete window expired",
          description: "Messages can only be deleted within 15 minutes of sending.",
          variant: "destructive",
        })
        return
      }

      let snapshot: CachedMessage | undefined
      trackMutation(message.uid, () => {
        if (!snapshot) return
        void restoreCachedMessage(db, snapshot).catch((error) => {
          console.warn("[db] failed to restore deleted message", error)
        })
      })

      void (async () => {
        try {
          snapshot = await findCachedMessage(db, message.uid)
          if (!snapshot) {
            settleMutation(message.uid)
            return
          }

          await markCachedMessageDeleted(db, message.uid)
          await api.remove({
            conversationId,
            uid: message.uid,
            clientId: newClientId(),
          })
        } catch {
          if (!pendingMutations.current.has(message.uid)) return
          playMessageHaptic("error")
          settleMutation(message.uid)
          if (snapshot) {
            await restoreCachedMessage(db, snapshot).catch((error) => {
              console.warn("[db] failed to restore deleted message", error)
            })
          }
          toast({ title: "Could not delete the message", variant: "destructive" })
        }
      })()
    },
    [api, conversationId, db, online, settleMutation, toast, trackMutation],
  )

  return useMemo(
    () => ({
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
    }),
    [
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
    ],
  )
}
