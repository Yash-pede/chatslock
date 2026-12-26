import { Redirect, router } from "expo-router"
import { View } from "react-native"
import { useAuth } from "@repo/utils"
import { Button, SafeArea, Spinner, Text } from "@repo/ui"

export default function Dashboard() {
  const { auth, signOut } = useAuth()

  if (auth.status === "restoring") {
    return (
      <SafeArea>
        <View className="flex-1 items-center justify-center">
          <Spinner size="sm" />
        </View>
      </SafeArea>
    )
  }

  if (auth.status !== "signedIn") return <Redirect href="/auth/login" />

  const handleSignOut = async () => {
    await signOut()
    router.replace("/auth/login")
  }

  return (
    <SafeArea>
      <View className="flex-1 items-center justify-center gap-6 px-6">
        <Text variant="h1">Dashboard</Text>
        <Text variant="muted">Admin panel coming soon.</Text>
        <Button variant="outline" onPress={() => void handleSignOut()}>
          Sign out
        </Button>
      </View>
    </SafeArea>
  )
}
