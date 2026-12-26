import { apiClient } from "./client"
import type {
  ConversationUserProfileWithStatus,
  Message,
  UserMemberConversation,
} from "@repo/types/schema"
import type { MediaContentType } from "@repo/types/req"

/** A media upload target returned by `POST /api/conversations/media` (presigned POST). */
export interface MediaPresignResult {
  uploadUrl: string
  /** S3 fields to send as multipart form fields, plus the file as field `"file"`. */
  fields: Record<string, string>
  /** Server-chosen object key; also the path of the stored object. */
  key: string
}

export type { UserMemberConversation }

/** Default page size for the conversation list. */
export const CHAT_PAGE_SIZE = 25

/** `GET /api/conversations/chat` — one page of the caller's conversations. */
export interface ChatPage {
  conversations: UserMemberConversation[]
  profiles: ConversationUserProfileWithStatus[]
  /** Base64url cursor for the next page; absent on the last page. */
  nextKey?: string
}

/** A single direct conversation as returned by the direct-chat endpoints. */
export interface ConversationSummary {
  conversationId: string
  conversationType: "DIRECT" | "GROUP" | "SUPPORT"
  unreadCount: number
  createdAt: number | null
}

/** One page of message history, newest first; `nextCursor` pages older. */
export interface MessagePage {
  messages: Message[]
  nextCursor?: string
}

/** Unwraps the server's `{ ok, data }` envelope when present. */
function unwrap<T>(body: unknown): T {
  if (body && typeof body === "object" && "data" in body && "ok" in body) {
    return (body as { data: T }).data
  }
  return body as T
}

/** HTTP status of a failed axios call, or `undefined` when offline/aborted. */
export function responseStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } } | null)?.response?.status
}

/**
 * Conversation endpoints. Screens call these instead of `apiClient` directly so
 * URL shapes and envelope handling stay in one place.
 */
export const conversationsApi = {
  /** `GET /api/conversations/direct?userId=` — one direct chat or `null`. */
  getDirectConversation: async (userId: string): Promise<ConversationSummary | null> => {
    const { data } = await apiClient.get("/api/conversations/direct", { params: { userId } })
    return unwrap<ConversationSummary | null>(data)
  },

  /** `POST /api/conversations/direct` — create/return a user+agent direct chat. */
  createDirectConversation: async (userId: string): Promise<ConversationSummary> => {
    const { data } = await apiClient.post("/api/conversations/direct", { userId })
    return unwrap<ConversationSummary>(data)
  },

  /** `GET /api/conversations/chat?pageSize=&startKey=` — caller's conversation memberships. */
  getChatPage: async (
    input: {
      pageSize?: number
      startKey?: string
    } = {},
  ): Promise<ChatPage> => {
    const { data } = await apiClient.get("/api/conversations/chat", {
      params: {
        pageSize: input.pageSize ?? CHAT_PAGE_SIZE,
        ...(input.startKey ? { startKey: input.startKey } : {}),
      },
    })
    return unwrap<ChatPage>(data)
  },

  /**
   * `GET /api/conversations/messages?conversationId=&cursor=&limit=&filter=`.
   * The composite id stays in the query string because `#` in a path breaks
   * at the URL/proxy layer. `filter=before` (default) pages older; `after`
   * pages newer than the cursor.
   */
  getMessages: async (input: {
    conversationId: string
    cursor?: string
    limit?: number
    filter?: "before" | "after"
  }): Promise<MessagePage> => {
    const { data } = await apiClient.get("/api/conversations/messages", {
      params: {
        conversationId: input.conversationId,
        ...(input.cursor ? { cursor: input.cursor } : {}),
        limit: input.limit ?? 25,
        ...(input.filter ? { filter: input.filter } : {}),
      },
    })
    return unwrap<MessagePage>(data)
  },

  /**
   * `GET /api/conversations/message?conversationId=&uid=` — one message by its
   * ULID, used to resolve a reply whose quoted message is not cached locally.
   */
  getMessage: async (input: { conversationId: string; uid: string }): Promise<Message> => {
    const { data } = await apiClient.get("/api/conversations/message", {
      params: { conversationId: input.conversationId, uid: input.uid },
    })
    return unwrap<Message>(data)
  },

  /**
   * `GET /api/conversations/peer-read?conversationId=` — the peer's last read
   * receipt, used to render the sender's blue ticks.
   */
  getPeerRead: async (input: {
    conversationId: string
  }): Promise<{ lastReadId: string | null; lastReadAt: number | null }> => {
    const { data } = await apiClient.get("/api/conversations/peer-read", {
      params: { conversationId: input.conversationId },
    })
    return unwrap<{ lastReadId: string | null; lastReadAt: number | null }>(data)
  },

  /** `POST /api/conversations/profiles` — peer profiles by id (batched). */

  /** `POST /api/conversations/media` — presigns a media upload (S3 POST). */
  getMediaPresign: async (input: {
    contentType: MediaContentType
    fileName: string
    fileSize: number
    conversationId: string
  }): Promise<MediaPresignResult> => {
    const { data } = await apiClient.post("/api/conversations/media", input)
    return unwrap<MediaPresignResult>(data)
  },
}

/** Uploads a local file to the media bucket via the presigned POST (multipart). */
export async function uploadMediaToBucket(input: {
  uploadUrl: string
  fields: Record<string, string>
  file: { uri: string; name: string; type: string }
}): Promise<void> {
  // Lazily imported: expo-file-system has no Node build, so a top-level import
  // would break SSR/static-render bundles that include this module.
  const { File: ExpoFile } = await import("expo-file-system")

  const form = new FormData()
  for (const [name, value] of Object.entries(input.fields)) {
    form.append(name, value)
  }
  // The file is last, under the field name the presigned policy expects. Expo's
  // winter fetch cannot serialize a `{ uri, name, type }` polyfill part, so use
  // an expo-file-system `File`, which implements Blob and exposes `.bytes()`.
  form.append("file", new ExpoFile(input.file.uri) as unknown as Blob)
  const res = await fetch(input.uploadUrl, { method: "POST", body: form })
  if (!res.ok) throw new Error("Could not upload the file. Please try again.")
}
