import * as SecureStore from "expo-secure-store"
import { Platform } from "react-native"
import type { AuthUser } from "./jwt"

export interface TokenPair {
  accessToken: string
  refreshToken: string
}

const REFRESH_TOKEN_KEY = "refresh_token"
const AUTH_CLIENT_KEY = "auth_client"
const SESSION_ID_KEY = "session_id"
const IDENTITY_KEY = "identity"

interface KeyValueStorage {
  setItem: (key: string, value: string) => Promise<void>
  getItem: (key: string) => Promise<string | null>
  deleteItem: (key: string) => Promise<void>
}

/**
 * `expo-secure-store` has no web implementation, so web sessions fall back to
 * localStorage; native keeps Keychain/Keystore. The SSR render bundle never
 * calls these (no localStorage during static render), and every call is
 * already fail-safe, so a missing store degrades to an unsigned-in session.
 */
const storage: KeyValueStorage =
  Platform.OS === "web"
    ? {
        async setItem(key, value) {
          if (typeof localStorage === "undefined") return
          localStorage.setItem(key, value)
        },
        async getItem(key) {
          if (typeof localStorage === "undefined") return null
          return localStorage.getItem(key)
        },
        async deleteItem(key) {
          if (typeof localStorage === "undefined") return
          localStorage.removeItem(key)
        },
      }
    : {
        async setItem(key, value) {
          await SecureStore.setItemAsync(key, value)
        },
        async getItem(key) {
          return SecureStore.getItemAsync(key)
        },
        async deleteItem(key) {
          await SecureStore.deleteItemAsync(key)
        },
      }

class SecureStorageService {
  // Store refresh token securely using Keychain/Keystore
  async storeRefreshToken(token: string): Promise<boolean> {
    try {
      await storage.setItem(REFRESH_TOKEN_KEY, token)
      return true
    } catch (error) {
      console.error("Failed to store refresh token:", error)
      return false
    }
  }

  // Retrieve refresh token from secure storage
  async getRefreshToken(): Promise<string | null> {
    try {
      const credentials = await storage.getItem(REFRESH_TOKEN_KEY)
      return credentials ?? null
    } catch (error) {
      console.error("Failed to retrieve refresh token:", error)
      return null
    }
  }

  // Remove refresh token from storage
  async removeRefreshToken(): Promise<boolean> {
    try {
      await storage.deleteItem(REFRESH_TOKEN_KEY)
      return true
    } catch (error) {
      console.error("Failed to remove refresh token:", error)
      return false
    }
  }

  /**
   * Cognito app client that issued the stored refresh token. Refresh tokens are
   * client-bound, so this must be sent back to /refresh. Absent for sessions
   * created before this was recorded.
   */
  async storeAuthClient(client: string): Promise<void> {
    try {
      await storage.setItem(AUTH_CLIENT_KEY, client)
    } catch (error) {
      console.error("Failed to store auth client:", error)
    }
  }

  async getAuthClient(): Promise<string | null> {
    try {
      return await storage.getItem(AUTH_CLIENT_KEY)
    } catch (error) {
      console.error("Failed to retrieve auth client:", error)
      return null
    }
  }

  async removeAuthClient(): Promise<void> {
    try {
      await storage.deleteItem(AUTH_CLIENT_KEY)
    } catch (error) {
      console.error("Failed to remove auth client:", error)
    }
  }

  /** Public id of the auth session this device is using. */
  async storeSessionId(sessionId: string): Promise<void> {
    try {
      await storage.setItem(SESSION_ID_KEY, sessionId)
    } catch (error) {
      console.error("Failed to store session id:", error)
    }
  }

  async getSessionId(): Promise<string | null> {
    try {
      return await storage.getItem(SESSION_ID_KEY)
    } catch (error) {
      console.error("Failed to retrieve session id:", error)
      return null
    }
  }

  async removeSessionId(): Promise<void> {
    try {
      await storage.deleteItem(SESSION_ID_KEY)
    } catch (error) {
      console.error("Failed to remove session id:", error)
    }
  }

  /**
   * Last identity decoded from a valid ID token. Kept so an offline launch can
   * open the cached app without a refresh round-trip; tokens are never stored.
   */
  async storeIdentity(identity: AuthUser): Promise<void> {
    try {
      await storage.setItem(IDENTITY_KEY, JSON.stringify(identity))
    } catch (error) {
      console.error("Failed to store identity:", error)
    }
  }

  async getIdentity(): Promise<AuthUser | null> {
    try {
      const raw = await storage.getItem(IDENTITY_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<AuthUser>
      if (!parsed.id || typeof parsed.id !== "string") return null
      return {
        id: parsed.id,
        username: typeof parsed.username === "string" ? parsed.username : null,
        email: typeof parsed.email === "string" ? parsed.email : null,
        phone: typeof parsed.phone === "string" ? parsed.phone : null,
        groups: Array.isArray(parsed.groups)
          ? parsed.groups.filter((g) => typeof g === "string")
          : [],
      }
    } catch (error) {
      console.error("Failed to retrieve identity:", error)
      return null
    }
  }

  async removeIdentity(): Promise<void> {
    try {
      await storage.deleteItem(IDENTITY_KEY)
    } catch (error) {
      console.error("Failed to remove identity:", error)
    }
  }

  // Clear all authentication data
  async clearAllTokens(): Promise<void> {
    await this.removeRefreshToken()
    await this.removeAuthClient()
    await this.removeSessionId()
    await this.removeIdentity()
  }
}

export const secureStorage = new SecureStorageService()
