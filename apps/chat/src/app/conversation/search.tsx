import { SafeArea, SearchBar, Text } from "@repo/ui"
import { Platform } from "expo"
import { useState } from "react"
import { KeyboardAvoidingView, TouchableWithoutFeedback, Keyboard, View } from "react-native"

export default function SearchChats() {
  const [query, setQuery] = useState("")
  return (
    <SafeArea edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        className="flex-1"
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === "ios" ? 64 : 0}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} disabled={!Keyboard.isVisible()}>
          <View className="flex-1 bg-background">
            <SearchBar value={query} onChangeText={setQuery} onClear={() => setQuery("")} />
            <Text>It is in Testing Will be updated Soon</Text>
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeArea>
  )
}
