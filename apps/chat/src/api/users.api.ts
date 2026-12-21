import { apiClient } from "@/api/client"
import type { ConversationUserProfileWithStatus, getUser } from "@repo/types/schema"
import type {
  AvatarContentType,
  ClientConversationStatus,
  PeerUserStatus,
  UserOnboardingRequest,
} from "@repo/types/req"

/** The signed-in user's profile, as returned by `GET /api/users/me`. */
export type Profile = getUser

/** True when the profile does not exist yet (first login → onboarding). */
export function isMissingProfile(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const { isAxiosError, response } = error as {
    isAxiosError?: boolean
    response?: { status?: number; data?: unknown }
  }
  if (isAxiosError !== true) return false
  if (response?.status === 404) return true

  const body = response?.data
  if (!body || typeof body !== "object") return false
  const { ok, error: apiError } = body as {
    ok?: boolean
    error?: { code?: string; message?: string }
  }
  if (ok !== false || !apiError) return false
  return (
    apiError.code === "NOT_FOUND" ||
    (typeof apiError.message === "string" && /user not found/i.test(apiError.message))
  )
}

/** Unwraps the server's `{ ok, data }` envelope when present. */
function unwrap<T>(body: unknown): T {
  if (body && typeof body === "object" && "data" in body && "ok" in body) {
    return (body as { data: T }).data
  }
  return body as T
}

export type OnboardingInput = UserOnboardingRequest["body"]

/** What the onboarding screen collects; `phone` comes from the session. */
export type OnboardingForm = Omit<OnboardingInput, "phone">

export interface UserSessionSummary {
  /** Stable public id for this session. */
  id: string
  deviceName: string
  platform: "ios" | "android" | "web" | null
  createdAt: number
  lastUsedAt: number
}

export interface UserSessionsResponse {
  sessions: UserSessionSummary[]
}

/**
 * User endpoints. Screens call these instead of `apiClient` directly so URL
 * shapes and envelope handling stay in one place.
 */
export const usersApi = {
  /** `GET /api/users/me` — 404 means the profile row has not been created yet. */
  getMe: async (): Promise<Profile> => {
    const { data } = await apiClient.get("/api/users/me")
    return unwrap<Profile>(data)
  },

  /** `POST /api/users/onboarding` — creates the profile row for a fresh session. */
  onboard: async (input: OnboardingInput): Promise<void> => {
    await apiClient.post("/api/users/onboarding", input)
  },

  /** `POST /api/users/sessions` — attaches the Expo token to this auth session. */
  updateSessionPushToken: async (input: {
    sessionId: string
    expoPushToken: string
  }): Promise<void> => {
    await apiClient.post("/api/users/sessions", input)
  },

  /**
   * `GET /api/users/profile?username=` — one public profile and its online
   * state. Also refreshes the caller's `lastActiveAt` server-side.
   */
  getProfile: async (username: string): Promise<ConversationUserProfileWithStatus> => {
    const { data } = await apiClient.get("/api/users/profile", { params: { username } })
    return unwrap<ConversationUserProfileWithStatus>(data)
  },

  /** `POST /api/users/profiles` — public profiles for a page of peer ids. */
  getProfiles: async (userIds: string[]): Promise<ConversationUserProfileWithStatus[]> => {
    const { data } = await apiClient.post("/api/users/profiles", { userIds })
    return unwrap<{ profiles: ConversationUserProfileWithStatus[] }>(data).profiles
  },

  /** `GET /api/users/search?username=` — prefix search over all public usernames. */
  searchByUsername: async (username: string): Promise<ConversationUserProfileWithStatus[]> => {
    const { data } = await apiClient.get("/api/users/search", { params: { username } })
    return unwrap<{ users: ConversationUserProfileWithStatus[] }>(data).users
  },

  /**
   * `POST /api/users/conversationMeta` — reports the conversation currently on
   * screen. CLOSED clears the server-side active conversation and publishes
   * OFFLINE to the user's channel.
   */
  setConversationMeta: async (input: {
    conversationId: string
    status: ClientConversationStatus
  }): Promise<PeerUserStatus | undefined> => {
    const { data } = await apiClient.post("/api/users/conversationMeta", input)
    return unwrap<{ peerStatus?: PeerUserStatus }>(data).peerStatus
  },

  /** `GET /api/users/sessions` — active auth sessions for this account. */
  getSessions: async (): Promise<UserSessionSummary[]> => {
    const { data } = await apiClient.get("/api/users/sessions")
    return unwrap<UserSessionsResponse>(data).sessions
  },

  /** `DELETE /api/users/sessions/:id` — ends one other session. */
  revokeSession: async (sessionId: string): Promise<void> => {
    await apiClient.delete(`/api/users/sessions/${encodeURIComponent(sessionId)}`)
  },

  /** `PATCH /api/users/me` — rename and/or set the avatar URL; returns the updated profile. */
  updateMe: async (input: { fullName?: string; avatar?: string }): Promise<Profile> => {
    const { data } = await apiClient.patch("/api/users/me", input)
    return unwrap<Profile>(data)
  },

  /**
   * Full avatar change: asks for a short-lived presigned PUT, uploads the file
   * bytes directly to S3, then confirms the key so the profile row stores the
   * resulting public URL. Returns the new avatar URL.
   */
  uploadAvatar: async (input: {
    uri: string
    contentType: AvatarContentType
    fileName: string
  }): Promise<string> => {
    const { data } = await apiClient.post("/api/users/avatar", {
      contentType: input.contentType,
      fileName: input.fileName,
    })
    const { uploadUrl, key } = unwrap<{ uploadUrl: string; key: string }>(data)

    const file = await fetch(input.uri)
    const blob = await file.blob()

    // S3 presigned PUT: no auth header, the signature is in the URL.
    const upload = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": input.contentType },
      body: blob,
    })
    if (!upload.ok) throw new Error("Could not upload the image. Please try again.")

    const confirmed = await apiClient.post("/api/users/avatar/confirm", { key })
    const { avatar } = unwrap<{ avatar: string }>(confirmed.data)

    return avatar
  },
}
