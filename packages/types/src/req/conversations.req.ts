import z from "zod"
import { baseSchema } from "./base"
import { compositeConversationId, messageIdSchema, ulid, userId } from "../schema"

/** Base64url-encoded JSON of DynamoDB `LastEvaluatedKey`; opaque to clients. */
export const maxStartKeyLength = 2048

export const getChatPageConversationSchema = baseSchema.extend({
  query: z.strictObject({
    pageSize: z.coerce
      .number()
      .int("Page size must be a whole number")
      .min(1, "Page size must be at least 1")
      .max(50, "Page size cannot exceed 25")
      .optional()
      .default(10),
    startKey: z
      .string()
      .min(1, "startKey cannot be empty")
      .max(maxStartKeyLength, `startKey cannot exceed ${maxStartKeyLength} characters`)
      .regex(/^[A-Za-z0-9_-]+$/, "startKey must be base64url encoded")
      .optional(),
  }),
})

export type GetChatPageConversationRequest = z.infer<typeof getChatPageConversationSchema>
export type GetChatPageConversationInput = z.input<typeof getChatPageConversationSchema>

/**
 * `GET /api/conversations/messages?conversationId=...`. The composite id stays
 * in the query string because `#` cannot appear (encoded or not) in a path:
 * proxies may decode `%23` and the URL parser then treats the rest as a
 * fragment. `filter=before` (default) returns messages strictly older than
 * `cursor`; `filter=after` returns messages strictly newer than `cursor`. The
 * response carries the boundary id on the page as `nextCursor`.
 */
export const getConversationMessagesSchema = baseSchema.extend({
  query: z.strictObject({
    conversationId: compositeConversationId,
    cursor: messageIdSchema.optional(),
    filter: z.enum(["before", "after"]).optional().default("before"),
    limit: z.coerce
      .number()
      .int("Limit must be a whole number")
      .min(1, "Limit must be at least 1")
      .max(50, "Limit cannot exceed 50")
      .optional()
      .default(25),
  }),
})

export type GetConversationMessagesRequest = z.infer<typeof getConversationMessagesSchema>

/**
 * `GET /api/conversations/message?conversationId=...&uid=...` — one message by
 * its ULID. The composite id stays in the query string for the same fragment
 * reason as `/messages`.
 */
export const getMessageSchema = baseSchema.extend({
  query: z.strictObject({
    conversationId: compositeConversationId,
    uid: ulid,
  }),
})

export type GetMessageRequest = z.infer<typeof getMessageSchema>

/**
 * `GET /api/conversations/peer-read?conversationId=…` — the peer's read receipt
 * (last message they read and when), used to render the sender's blue ticks.
 */
export const getPeerReadSchema = baseSchema.extend({
  query: z.strictObject({
    conversationId: compositeConversationId,
  }),
})

export type GetPeerReadRequest = z.infer<typeof getPeerReadSchema>

/** `GET /api/conversations/direct?userId=` — the direct chat with one peer. */
export const getDirectConversationSchema = baseSchema.extend({
  query: z.strictObject({
    userId,
  }),
})
export type GetDirectConversationRequest = z.infer<typeof getDirectConversationSchema>

/** `POST /api/conversations/direct` — create (or return) a direct chat. */
export const createDirectConversationSchema = baseSchema.extend({
  body: z.strictObject({
    userId,
  }),
})
export type CreateDirectConversationRequest = z.infer<typeof createDirectConversationSchema>

/** Max peers resolvable in one request (the chat page's page size). */
export const MAX_PROFILE_LOOKUP = 25
