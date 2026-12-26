import { router } from "expo-router"
import { View } from "react-native"
import { BrandMark, Button, SafeArea, Text } from "@repo/ui"

const appIcon = require("../../assets/images/icon.png")

export default function NotFound() {
  return (
    <SafeArea>
      <View className="flex-1 items-center justify-center gap-6 px-6">
        <BrandMark source={appIcon} />
        <View className="items-center gap-1.5">
          <Text variant="h1">404</Text>
          <Text variant="muted" className="text-center">
            The page you&apos;re looking for doesn&apos;t exist.
          </Text>
        </View>
        <Button onPress={() => router.replace("/")}>Back to login</Button>
      </View>
    </SafeArea>
  )
}
