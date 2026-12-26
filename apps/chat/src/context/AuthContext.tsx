import {
  AuthProvider as SharedAuthProvider,
  useAuth,
  useIdentity,
  type AuthState,
} from "@repo/utils"
import { clearLocalCache, useLocalDb } from "@/db"

export { useAuth, useIdentity, type AuthState }

/**
 * Chatslock's auth provider: the shared session provider from `@repo/utils`
 * plus the app's own cleanup — cached chats/messages must not be visible to
 * the next account.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { db } = useLocalDb()

  return (
    <SharedAuthProvider
      onSessionEnd={() => {
        void clearLocalCache(db).catch((cacheError) => {
          console.warn("[db] failed to clear local cache", cacheError)
        })
      }}
    >
      {children}
    </SharedAuthProvider>
  )
}
