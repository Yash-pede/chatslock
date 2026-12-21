import { conversationsDao, usersDao } from "@repo/api/dao"
import {
  messagePushNotification,
  sendPushNotifications,
  type PushNotificationBatchItem,
} from "@repo/api/notifications"
import {
  getPeerUserId,
  messageSchema,
  type ConversationId,
  type Message,
  type UserId,
} from "@repo/types/schema"
import type { Context, SQSEvent, SQSHandler, SQSRecord } from "aws-lambda"

interface NotificationJob {
  userId: UserId
  conversationId: ConversationId
  message: Message
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

/**
 * The queue carries either `{ userId, conversationId, message }` or the
 * `Message` itself (which already contains sender and conversation ids).
 */
const parseNotificationJob = (record: SQSRecord): NotificationJob | null => {
  let body: unknown
  try {
    body = JSON.parse(record.body)
  } catch (error) {
    console.warn("Skipping notification with invalid JSON body", {
      messageId: record.messageId,
      error,
    })
    return null
  }

  if (!isObject(body)) {
    console.warn("Skipping notification with non-object body", { messageId: record.messageId })
    return null
  }

  const payload = "message" in body ? body.message : body
  const parsed = messageSchema.safeParse(payload)
  if (!parsed.success) {
    console.warn("Skipping notification with invalid message payload", {
      messageId: record.messageId,
      issues: parsed.error.issues,
    })
    return null
  }

  const message = parsed.data
  return {
    userId: message.senderId,
    conversationId: message.conversationId,
    message,
  }
}

/**
 * Builds the push item for one queued message. Returns `null` when the peer
 * has no active tokens or is currently viewing the conversation.
 */
const buildPeerNotification = async ({
  userId,
  conversationId,
  message,
}: NotificationJob): Promise<PushNotificationBatchItem | null> => {
  try {
    const peerId = getPeerUserId(conversationId, userId)
    if (!peerId) return null

    const peerActiveConversation = await conversationsDao.getUserActiveConversation({
      userId: peerId,
    })
    if (peerActiveConversation === conversationId) return null

    const [sender, sessions] = await Promise.all([
      usersDao.getUserById({ userId }).catch((error) => {
        console.warn("Could not load sender for notification", { error })
        return undefined
      }),
      usersDao.getAuthSessions({ userId: peerId }),
    ])

    const now = Math.floor(Date.now() / 1000)
    const tokens = sessions
      .filter((session) => session.expiresAt > now)
      .map((session) => session.expoPushToken)
      .filter((token): token is string => Boolean(token))
    if (tokens.length === 0) return null

    return {
      tokens,
      ...messagePushNotification(message, sender?.username ?? "New message"),
    }
  } catch (error) {
    console.warn("Peer notification skipped", { error, conversationId, userId })
    return null
  }
}

export const handler: SQSHandler = async (
  event: SQSEvent,
  _context: Context,
): Promise<void> => {
  const jobs = event.Records.map(parseNotificationJob).filter(
    (job): job is NotificationJob => job !== null,
  )
  if (jobs.length === 0) return

  const notifications = (await Promise.all(jobs.map(buildPeerNotification))).filter(
    (item): item is PushNotificationBatchItem => item !== null,
  )
  if (notifications.length === 0) return

  // One Expo batch for the whole SQS batch (chunked to Expo's 100-message limit).
  await sendPushNotifications(notifications)
  console.info("Push notifications sent", {
    records: event.Records.length,
    notifications: notifications.length,
  })
}
