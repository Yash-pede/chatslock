import { Stack } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import {
  AuthProvider,
  ProfileProvider,
  type PendingAgentService,
  type ProfileCache,
} from "@repo/utils"
import { ThemeProvider, ToastProvider } from "@repo/ui"
import "../../global.css"
import "@/lib/api"

/** Admin has no offline profile store (yet); the shared provider gets no-ops. */
const adminProfileCache: ProfileCache = {
  getCachedProfile: async () => null,
  cacheProfile: async () => {},
}

/** Invite/referrer persistence is a chat-app concern; admins never use it. */
const noPendingAgent: PendingAgentService = {
  load: async () => null,
  save: async () => {},
  clear: async () => {},
  readReferrerOnce: async () => null,
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <ProfileProvider cache={adminProfileCache} pendingAgent={noPendingAgent}>
              <StatusBar style="auto" />
              <Stack screenOptions={{ headerShown: false }} />
            </ProfileProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  )
}
