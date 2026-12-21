import Expo, { type ExpoPushMessage, type ExpoPushTicket } from "expo-server-sdk"
import { MEDIA_PREVIEW_LABEL, type Message } from "@repo/types/schema"

/** Optional; only needed when Expo push security is enabled. */
const expo = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN })

export interface PushNotificationContent {
  title: string
  body: string
  /** Android rich notification image. The raw URL is also in `data`. */
  imageUrl?: string
  data?: Record<string, unknown>
}

export type PushNotificationBatchItem = PushNotificationContent & { tokens: string[] }

const buildPushMessages = ({
  tokens,
  title,
  body,
  imageUrl,
  data,
}: PushNotificationBatchItem): ExpoPushMessage[] => {
  const validTokens = [...new Set(tokens)].filter((token) => Expo.isExpoPushToken(token))
  const conversationId =
    typeof data?.conversationId === "string" && data.conversationId.length > 0
      ? data.conversationId
      : undefined

  return validTokens.map((token) => ({
    to: token,
    sound: "default",
    channelId: "default",
    priority: "high",
    ttl: 60 * 60,
    title,
    body,
    ...(data ? { data } : {}),
    ...(imageUrl ? { richContent: { image: imageUrl } } : {}),
    // Group stacked notifications per conversation. Do not set `tag` or
    // `collapseId` to the conversation id, because those replace the existing
    // notification instead of keeping every message in the thread.
    ...(conversationId ? { threadId: conversationId } : {}),
  }))
}

const sendExpoPushMessages = async (messages: ExpoPushMessage[]): Promise<void> => {
  if (messages.length === 0) return

  try {
    for (const chunk of expo.chunkPushNotifications(messages)) {
      const tickets: ExpoPushTicket[] = await expo.sendPushNotificationsAsync(chunk)

      for (const ticket of tickets) {
        if (ticket.status === "error") {
          console.warn("[push] ticket rejected", {
            message: ticket.message,
            error: ticket.details?.error,
            token: ticket.details?.expoPushToken,
          })
        }
      }
    }
  } catch (error) {
    console.error("[push] failed to send notification", error)
  }
}

/**
 * Sends a batch of notifications in as few Expo requests as possible. Expo
 * caps each request at 100 messages, so the combined list is chunked.
 *
 * Invalid tokens are dropped and delivery errors are logged instead of thrown:
 * a failed push must never fail the action that produced it.
 */
export const sendPushNotifications = async (
  notifications: PushNotificationBatchItem[],
): Promise<void> => {
  const messages = notifications.flatMap(buildPushMessages)
  await sendExpoPushMessages(messages)
}

/** Sends one notification to every valid Expo token. */
export const sendPushNotification = async (
  notification: PushNotificationBatchItem,
): Promise<void> => {
  await sendPushNotifications([notification])
}

export const MEDIA_BODY = MEDIA_PREVIEW_LABEL

/**
 * Push content for a stored message. The sender's username is the title; text
 * messages use the body, media messages use a short label and, for images, the
 * attachment URL as rich content.
 */
export const messagePushNotification = (
  message: Message,
  senderName: string,
): PushNotificationContent => {
  const data: Record<string, unknown> = {
    conversationId: message.conversationId,
    uid: message.uid,
    messageId: message.messageId,
    messageType: message.type,
  }
  if (message.attachment) data.attachmentUrl = message.attachment.url

  if (message.type === "TEXT") {
    return { title: senderName, body: message.body ?? "New message", data }
  }

  return {
    title: senderName,
    body: MEDIA_BODY[message.type],
    ...(message.type === "IMAGE" && message.attachment ? { imageUrl: message.attachment.url } : {}),
    data,
  }
}
