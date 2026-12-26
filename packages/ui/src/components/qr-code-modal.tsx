import { Modal, Pressable, View } from "react-native"
import Animated, { FadeIn, FadeOut, ZoomIn, ZoomOut } from "react-native-reanimated"
import QRCode from "react-native-qrcode-svg"
import { X } from "lucide-react-native"
import { Text } from "./text"
import { useThemeColors } from "./theme-provider"

export interface QrCodeModalProps {
  visible: boolean
  value: string
  label?: string
  onClose: () => void
}

/** Fullscreen overlay with a large scannable QR code and a close button. */
export function QrCodeModal({ visible, value, label, onClose }: QrCodeModalProps) {
  const colors = useThemeColors()

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {visible ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(140)}
          className="flex-1 items-center justify-center bg-black/70 px-6"
        >
          <Pressable
            className="absolute inset-0"
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />

          <Animated.View
            entering={ZoomIn.springify().damping(60)}
            exiting={ZoomOut.duration(140)}
            className="w-full max-w-sm items-center rounded-3xl border border-border bg-card p-6"
          >
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              className="absolute right-4 top-4 z-10 h-10 w-10 items-center justify-center rounded-full bg-secondary"
            >
              <X size={20} color={colors.foreground} />
            </Pressable>

            <View className="items-center justify-center rounded-2xl bg-white p-4">
              <QRCode value={value || " "} size={240} color="#18181b" backgroundColor="#ffffff" />
            </View>

            {label ? (
              <Text numberOfLines={2} className="mt-5 text-center font-medium text-foreground">
                {label}
              </Text>
            ) : null}
            <Text variant="small" className="mt-1 text-center font-normal text-muted-foreground">
              Scan with your camera to open the link
            </Text>
          </Animated.View>
        </Animated.View>
      ) : null}
    </Modal>
  )
}
