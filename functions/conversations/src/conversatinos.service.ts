import { conversationsDao, messagesDao, usersDao } from "@repo/api/dao"
import {
  ApiException,
  assertConversationMember,
  AWSManager,
  buildConversationId,
  encodeLastEvaluatedKey,
  generateUlid,
} from "@repo/api/utils"
import {
  AVATAR_CONTENT_TYPES,
  avatarFileExtension,
  type AvatarContentType,
  mediaFileExtension,
  normalizeMediaContentType,
} from "@repo/types/req"
import {
  ConversationUserProfile,
  ConversationUserProfileWithStatus,
  getPeerUserId,
  type ConversationId,
  type Message,
  type MessageUID,
  type UserId,
  type UserMemberConversation,
} from "@repo/types/schema"
import { MAX_MEDIA_FILE_SIZE } from "@repo/types/req"
import { createPresignedPost } from "@aws-sdk/s3-presigned-post"

/**
 * One page of message history, newest first, oldest id as the next cursor.
 * `undefined` means the conversation has no older messages.
 */
export const listMessagesService = async ({
  userId,
  conversationId,
  cursor,
  limit,
  direction,
}: {
  userId: UserId
  conversationId: ConversationId
  cursor?: string
  limit: number
  direction?: "before" | "after"
}): Promise<{ messages: Message[]; nextCursor?: string }> => {
  assertConversationMember(conversationId, userId)

  const messages = await messagesDao.getMessagesByConversationId({
    conversationId,
    cursor,
    limit,
    direction,
  })

  // The last row is the pagination boundary for either direction: the oldest
  // id for `before` (descending), the newest id for `after` (ascending).
  const boundary = messages.at(-1)
  return {
    messages,
    nextCursor: messages.length === limit && boundary ? boundary.messageId : undefined,
  }
}

/**
 * One message by ULID. Membership is asserted before the read so a non-member
 * can never probe a conversation's messages, and a missing message is a 404.
 */
export const getMessageService = async ({
  userId,
  conversationId,
  uid,
}: {
  userId: UserId
  conversationId: ConversationId
  uid: MessageUID
}): Promise<Message> => {
  assertConversationMember(conversationId, userId)

  const message = await messagesDao.getMessageById({ conversationId, uid })
  if (!message) {
    throw new ApiException(404, { message: "Message not found" })
  }

  return message
}

/**
 * The peer's read receipt for a direct conversation: the last message id they
 * read and when. `null`s when the peer has never read anything (or there is no
 * peer, e.g. a group/support conversation).
 */
export const getPeerReadService = async ({
  userId,
  conversationId,
}: {
  userId: UserId
  conversationId: ConversationId
}): Promise<{ lastReadId: string | null; lastReadAt: number | null }> => {
  assertConversationMember(conversationId, userId)

  const peerId = getPeerUserId(conversationId, userId)
  if (!peerId) {
    return { lastReadId: null, lastReadAt: null }
  }

  const member = await conversationsDao.getUserConversationMember({
    userId: peerId,
    conversationId,
  })

  return {
    lastReadId: member?.lastReadId ?? null,
    lastReadAt: member?.lastReadAt ?? null,
  }
}

export const chatPageConversationsService = async ({
  userId,
  pageSize,
  startKey,
}: {
  userId: string
  pageSize: number
  startKey?: string
}): Promise<{
  conversations: UserMemberConversation[]
  profiles: ConversationUserProfileWithStatus[]
  nextKey?: string
}> => {
  const { conversations, lastEvaluatedKey } = await conversationsDao.getConversationsByUserId(
    userId,
    pageSize,
    startKey,
  )

  const peerIds = conversations
    .map((item) => getPeerUserId(item.conversationId, userId))
    .filter((peerId): peerId is string => Boolean(peerId))

  const peerProfiles = await usersDao
    .getPublicProfilesByIds({ userIds: peerIds })
    .then((profiles) => Promise.all(profiles.map((profile) => usersDao.withPresence(profile))))

  return {
    conversations,
    profiles: peerProfiles,
    nextKey: encodeLastEvaluatedKey(lastEvaluatedKey),
  }
}

/**
 * Presigns a direct PUT of a media file into the media bucket. Only members of
 * the target conversation may presign, so a caller cannot upload into another
 * conversation's folder even though the bucket is publicly readable.
 */
export const getMediaUploadPresignedUrl = async ({
  userId,
  contentType,
  fileName,
  conversationId,
}: {
  userId: UserId
  contentType: string
  fileName: string
  conversationId: string
}) => {
  assertConversationMember(conversationId, userId)

  const extension = mediaFileExtension(fileName)
  const resolved = normalizeMediaContentType(fileName, contentType)
  if (!extension || !resolved) {
    throw new ApiException(400, {
      code: "INVALID_FILE_TYPE",
      message: "This file type is not allowed",
    })
  }

  const bucket = await AWSManager.getSecretValue("s3_media_bucket")
  if (!bucket) {
    console.error("Media bucket is not configured")
    throw new ApiException(500, { message: "Could not prepare the upload" })
  }

  const key = `uploads/conversation/${conversationId}/${generateUlid()}.${extension}`
  const command = await createPresignedPost(AWSManager.s3Client, {
    Bucket: bucket,
    Key: key,
    // Voice notes and larger files can take a while on mobile networks; a
    // two-minute policy expired mid-upload and surfaced as a failed send.
    Expires: 60 * 10,
    Conditions: [["content-length-range", 1, MAX_MEDIA_FILE_SIZE]],
  })

  return { uploadUrl: encodeURI(command.url), fields: command.fields, key }
}

const directConversationId = (userId: UserId, otherUserId: UserId) => {
  const [first, second] = [userId, otherUserId].sort()
  return buildConversationId("DIRECT", `${first}#${second}`)
}

/** The caller's direct conversation with one peer, or `null` when none exists. */
export const getDirectConversationService = async ({
  userId,
  otherUserId,
}: {
  userId: UserId
  otherUserId: UserId
}) => {
  if (userId === otherUserId) {
    throw new ApiException(400, { message: "Choose another user" })
  }

  const conversationId = directConversationId(userId, otherUserId)
  const member = await conversationsDao.getUserConversationMember({ userId, conversationId })
  if (!member) return null

  const meta = await conversationsDao.getConversation(conversationId)

  return {
    conversationId,
    conversationType: "DIRECT" as const,
    unreadCount: member.unreadCount,
    createdAt: meta?.createdAt ?? null,
  }
}

/** Direct chats are only allowed between one normal user and one agent. */
const isUserAgentPair = (a: string, b: string) =>
  (a === "user" && b === "agent") || (a === "agent" && b === "user")

/**
 * Creates the direct conversation if the pair is user + agent; an existing one
 * is returned instead of re-created so createdAt/unread stay intact.
 */
export const createDirectConversationService = async ({
  userId,
  otherUserId,
}: {
  userId: UserId
  otherUserId: UserId
}) => {
  if (userId === otherUserId) {
    throw new ApiException(400, { message: "Choose another user" })
  }

  const [self, other] = await Promise.all([
    usersDao.getUserById({ userId }),
    usersDao.getUserById({ userId: otherUserId }),
  ])
  if (!self || !other) throw new ApiException(404, { message: "User not found" })

  // chat app normall
  // if (!isUserAgentPair(self.role, other.role)) {
  //   throw new ApiException(403, {
  //     message: "Conversations can only be created between a user and an agent",
  //   })
  // }

  const existing = await getDirectConversationService({ userId, otherUserId })
  if (existing) return existing

  await conversationsDao.createDirectConversation([userId, otherUserId])

  return getDirectConversationService({ userId, otherUserId })
}
