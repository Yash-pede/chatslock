import { useMemo } from "react"
import {
  ProfileProvider as SharedProfileProvider,
  useProfile,
  useUser,
  type Flow,
  type Profile,
  type ProfileState,
} from "@repo/utils"
import { cacheSelfProfile, getCachedSelfProfile, useLocalDb } from "@/db"
import {
  clearPendingAgent,
  loadPendingAgent,
  readInstallReferrerAgentOnce,
  savePendingAgent,
} from "@/lib/pending-agent"

export { useProfile, useUser, type Flow, type ProfileState }

/** Invite-link / Play-referrer persistence backed by the app's secure store. */
const pendingAgent = {
  load: loadPendingAgent,
  save: savePendingAgent,
  clear: clearPendingAgent,
  readReferrerOnce: readInstallReferrerAgentOnce,
}

/**
 * Chatslock's profile provider: the shared `/me` flow from `@repo/utils` with
 * the app's SQLite profile cache and invite persistence wired in.
 */
export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const { db } = useLocalDb()

  const cache = useMemo(
    () => ({
      getCachedProfile: (userId: string) => getCachedSelfProfile(db, userId),
      cacheProfile: (profile: Profile) => cacheSelfProfile(db, profile),
    }),
    [db],
  )

  return (
    <SharedProfileProvider cache={cache} pendingAgent={pendingAgent}>
      {children}
    </SharedProfileProvider>
  )
}
