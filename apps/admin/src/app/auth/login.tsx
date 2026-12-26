import { useRef, useState, type ElementRef } from "react"
import { Redirect, router } from "expo-router"
import { ScrollView, TextInput, View } from "react-native"
import { extractErrorMessage, useAuth } from "@repo/utils"
import {
  BrandMark,
  Button,
  Input,
  Label,
  PasswordInput,
  SafeArea,
  Spinner,
  Text,
  useToast,
} from "@repo/ui"

const appIcon = require("../../../assets/images/icon.png")

export default function Login() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [signingIn, setSigningIn] = useState(false)
  const passwordRef = useRef<ElementRef<typeof TextInput>>(null)
  const { toast } = useToast()
  const { auth, signInAsAgent } = useAuth()

  if (auth.status === "signedIn") return <Redirect href="/dashboard" />

  if (auth.status === "restoring") {
    return (
      <SafeArea>
        <View className="flex-1 items-center justify-center gap-4">
          <BrandMark source={appIcon} />
          <Spinner size="sm" />
        </View>
      </SafeArea>
    )
  }

  // One sign-in at a time: the return key can fire alongside the button.
  const handleSignIn = async () => {
    if (signingIn) return
    setSigningIn(true)
    try {
      await signInAsAgent({ username, password })
      router.replace("/dashboard")
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: extractErrorMessage(error),
        variant: "destructive",
      })
    } finally {
      setSigningIn(false)
    }
  }

  return (
    <SafeArea>
      <ScrollView
        className="flex-1"
        contentContainerClassName="flex-grow items-center justify-center px-6 py-10"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="w-full max-w-md gap-6 rounded-2xl border border-border bg-card p-8">
          <View className="items-center gap-4">
            <BrandMark source={appIcon} />
            <View className="items-center gap-1.5">
              <Text variant="h2">Chatslock Admin</Text>
              <Text variant="muted">Sign in to manage your Pannel</Text>
            </View>
          </View>

          <View className="gap-4">
            <View>
              <Label>Username</Label>
              <Input
                placeholder="username"
                value={username}
                onChangeText={setUsername}
                autoFocus
                autoCapitalize="none"
                autoComplete="username"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                accessibilityLabel="Username"
              />
            </View>
            <View>
              <Label>Password</Label>
              <PasswordInput
                ref={passwordRef}
                placeholder="Enter your password"
                value={password}
                onChangeText={setPassword}
                autoComplete="password"
                returnKeyType="done"
                onSubmitEditing={handleSignIn}
                accessibilityLabel="Password"
              />
            </View>
          </View>

          <Button
            size="lg"
            loading={signingIn}
            disabled={!username || !password}
            onPress={handleSignIn}
            className="mt-1"
          >
            Sign in
          </Button>
        </View>
      </ScrollView>
    </SafeArea>
  )
}
