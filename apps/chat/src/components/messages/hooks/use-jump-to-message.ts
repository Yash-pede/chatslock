import { useCallback, useEffect, useRef, useState } from "react"
import type { FlashListRef } from "@shopify/flash-list"
import { useToast } from "@repo/ui"
import type { ChatMessage } from "../types"

/** How long the tint stays lit after the instant jump lands. */
const HIGHLIGHT_DURATION_MS = 2000
/** Instant corrective scrolls after the initial jump, so it lands centered. */
const SETTLE_DELAYS_MS = [120, 280]

/**
 * Tapping a reply quote jumps straight to the quoted message: the target is
 * resolved (which replaces the render window with the message ± its page), the
 * list is positioned on it instantly (no scroll animation, with corrective
 * passes so it does not stop mid-way), and the bubble is tinted briefly.
 */
export function useJumpToMessage({
  listRef,
  messages,
  resolveMessage,
}: {
  listRef: React.RefObject<FlashListRef<ChatMessage> | null>
  messages: ChatMessage[]
  /** Replaces the render window around the target; false if it is gone. */
  resolveMessage: (uid: string) => Promise<boolean>
}) {
  const { toast } = useToast()
  const [highlightUid, setHighlightUid] = useState<string | null>(null)
  const pendingUidRef = useRef<string | null>(null)
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const settleTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const messagesRef = useRef(messages)

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const lightUp = useCallback((uid: string) => {
    setHighlightUid(uid)
    clearTimeout(clearTimerRef.current)
    clearTimerRef.current = setTimeout(() => {
      setHighlightUid((current) => (current === uid ? null : current))
    }, HIGHLIGHT_DURATION_MS)
  }, [])

  /** Instant scroll to center the target, plus corrective passes. */
  const centerInstant = useCallback(
    (uid: string) => {
      const scrollTo = () => {
        const index = messagesRef.current.findIndex((message) => message.uid === uid)
        if (index < 0) return
        listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
      }

      scrollTo()
      for (const timer of settleTimersRef.current) clearTimeout(timer)
      settleTimersRef.current = SETTLE_DELAYS_MS.map((delay) => setTimeout(scrollTo, delay))
    },
    [listRef],
  )

  const jumpTo = useCallback(
    (uid: string) => {
      // Fast path: already rendered — jump instantly.
      const index = messagesRef.current.findIndex((message) => message.uid === uid)
      if (index >= 0) {
        centerInstant(uid)
        lightUp(uid)
        return
      }

      pendingUidRef.current = uid
      void resolveMessage(uid)
        .then((ok) => {
          if (!ok) {
            pendingUidRef.current = null
            toast({
              title: "Message unavailable",
              description: "This message may have expired or been removed.",
            })
          }
        })
        .catch(() => {
          pendingUidRef.current = null
          toast({
            title: "Message unavailable",
            description: "This message may have expired or been removed.",
          })
        })
    },
    [centerInstant, lightUp, resolveMessage, toast],
  )

  // When the window replaces and the target renders, position it instantly.
  useEffect(() => {
    const pending = pendingUidRef.current
    if (!pending) return
    const index = messages.findIndex((message) => message.uid === pending)
    if (index < 0) return

    pendingUidRef.current = null
    centerInstant(pending)
    // Light up on the next tick so it applies after the instant jump renders.
    clearTimeout(clearTimerRef.current)
    clearTimerRef.current = setTimeout(() => lightUp(pending), 50)
  }, [centerInstant, lightUp, messages])

  useEffect(() => {
    const clear = clearTimerRef.current
    const settles = settleTimersRef.current
    return () => {
      clearTimeout(clear)
      for (const timer of settles) clearTimeout(timer)
    }
  }, [])

  return { jumpTo, highlightUid }
}
