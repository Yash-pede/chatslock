import { Redirect } from "expo-router"
import { View } from "react-native"
import { useAuth } from "@repo/utils"
import { BrandMark, SafeArea, Spinner } from "@repo/ui"

const appIcon = require("../../assets/images/icon.png")

/** Root switch: signed-in admins land on the dashboard, everyone else on login. */
export default function Index() {
  const { auth } = useAuth()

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

  return <Redirect href={auth.status === "signedIn" ? "/dashboard" : "/auth/login"} />
}
