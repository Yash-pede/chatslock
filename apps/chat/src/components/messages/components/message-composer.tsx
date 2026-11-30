import { useRef, useState } from "react"
import {
  Alert,
  Pressable,
  TextInput,
  useColorScheme,
  type TextInputInstance,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import * as ImagePicker from "expo-image-picker"
import * as DocumentPicker from "expo-document-picker"
import {
  Camera,
  FileText,
  Image as ImageIcon,
  Mic,
  Paperclip,
  SendHorizontal,
  Trash2,
} from "lucide-react-native"
import { Text, Waveform, useToast, useThemeColors } from "@repo/ui"
import { MAX_MESSAGE_LENGTH } from "@repo/types/schema"
import { AttachmentTray, type TrayAction } from "./attachment-tray"
import { useAudioRecorder, type RecordedAudio } from "../hooks/use-audio-recorder"
import type { PickedMedia } from "../types"

export interface MessageComposerProps {
  /** Return `false` to keep the typed text (e.g. the send was rejected). */
  onSend: (text: string) => boolean | void | Promise<boolean | void>
  onSendMedia?: (media: PickedMedia) => void | Promise<void>
  onSendAudio?: (audio: RecordedAudio & { fileName: string; mimeType: string }) => void
  /** Called on every change with whether the composer has text, so the parent can publish typing state (START/STOP). */
  onTyping?: (typing: boolean) => void
  disabled?: boolean
  emojiOpen?: boolean
  onEmojiOpenChange?: (open: boolean) => void
}

/** Voice notes are recorded as AAC in an MP4 container (`m4a`). */
const VOICE_MIME = "audio/mp4"
/** Recordings shorter than this are treated as an accidental tap. */
const MIN_RECORDING_MS = 400

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, "0")}`
}

export function MessageComposer({
  onSend,
  onSendMedia,
  onSendAudio,
  onTyping,
  disabled = false,
}: MessageComposerProps) {
  const colors = useThemeColors()
  const insets = useSafeAreaInsets()
  const dark = useColorScheme() === "dark"
  const { toast } = useToast()
  const recorder = useAudioRecorder()
  const inputRef = useRef<TextInputInstance>(null)
  const [value, setValue] = useState("")
  const [trayOpen, setTrayOpen] = useState(false)
  const canSend = value.trim().length > 0 && value.length <= MAX_MESSAGE_LENGTH && !disabled
  const nearLimit = value.length >= MAX_MESSAGE_LENGTH - 200
  const recording = recorder.isRecording

  const submit = async () => {
    const text = value.trim()
    if (!text || text.length > MAX_MESSAGE_LENGTH) return
    const sent = await onSend(text)
    if (sent === false) return
    setValue("")
    onTyping?.(false)
  }

  const startRecording = async () => {
    const granted = await recorder.start()
    if (!granted) {
      toast({
        title: "Microphone access needed",
        description: "Allow microphone access to send voice messages.",
        variant: "destructive",
      })
    }
  }

  const stopAndSend = async () => {
    const recorded = await recorder.stop()
    if (!recorded || recorded.durationMs < MIN_RECORDING_MS) return
    onSendAudio?.({ ...recorded, fileName: `voice-${Date.now()}.m4a`, mimeType: VOICE_MIME })
  }

  const emitMedia = (
    uri: string,
    fileName: string,
    mimeType: string,
    sizeBytes: number,
    size?: { width?: number; height?: number },
  ) => {
    if (!onSendMedia) return
    void onSendMedia({ uri, fileName, mimeType, sizeBytes, ...size })
  }

  const pickImageOrVideo = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      Alert.alert("Media access needed", "Allow photo library access to send media.")
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      quality: 1,
    })
    const asset = result.canceled ? undefined : result.assets[0]
    if (!asset) return
    emitMedia(
      asset.uri,
      asset.fileName ?? "media",
      asset.mimeType ?? "application/octet-stream",
      asset.fileSize ?? 0,
      { width: asset.width, height: asset.height },
    )
  }

  const openCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync()
    if (!permission.granted) {
      Alert.alert("Camera access needed", "Allow camera access to send photos.")
      return
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images", "videos"],
      allowsEditing: true,
      quality: 1,
    })
    const asset = result.canceled ? undefined : result.assets[0]
    if (!asset) return
    emitMedia(
      asset.uri,
      asset.fileName ?? "camera",
      asset.mimeType ?? "image/jpeg",
      asset.fileSize ?? 0,
      { width: asset.width, height: asset.height },
    )
  }

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      type: "*/*",
    })
    const asset = result.canceled ? undefined : result.assets[0]
    if (!asset) return
    emitMedia(
      asset.uri,
      asset.name ?? "document",
      asset.mimeType ?? "application/octet-stream",
      asset.size ?? 0,
    )
  }

  const attachActions: TrayAction[] = [
    {
      key: "media",
      label: "Photos & Videos",
      tint: "#7C5CFC",
      icon: <ImageIcon size={24} color="#ffffff" />,
      onPress: () => void pickImageOrVideo(),
    },
    {
      key: "document",
      label: "Document",
      tint: "#2AABEE",
      icon: <FileText size={24} color="#ffffff" />,
      onPress: () => void pickDocument(),
    },
  ]

  return (
    <View className="border-t border-border bg-background" style={{ paddingBottom: insets.bottom }}>
      {nearLimit ? (
        <Text variant="small" className="px-4 pt-1 text-right font-normal text-muted-foreground">
          {value.length}/{MAX_MESSAGE_LENGTH}
        </Text>
      ) : null}
      <View className="flex-row items-end gap-2 px-3 pt-2">
        {recording ? (
          <Pressable
            onPress={() => void recorder.cancel()}
            accessibilityRole="button"
            accessibilityLabel="Cancel recording"
            hitSlop={8}
            className="h-10 w-10 items-center justify-center rounded-full"
          >
            <Trash2 size={20} color={colors.destructive} />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => setTrayOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Attach"
            hitSlop={8}
            disabled={!onSendMedia}
            className={`h-10 w-10 items-center justify-center rounded-full ${
              onSendMedia ? "" : "opacity-40"
            }`}
          >
            <Paperclip size={20} color={colors.mutedForeground} />
          </Pressable>
        )}

        {recording ? (
          <View className="min-h-10 flex-1 flex-row items-center gap-2 rounded-2xl bg-secondary px-3 py-2">
            <View className="h-2.5 w-2.5 rounded-full bg-destructive" />
            <Text className="text-xs" style={{ color: colors.mutedForeground }}>
              {formatDuration(recorder.durationMs)}
            </Text>
            <Waveform
              mode="livemic"
              levels={recorder.levels.length > 0 ? recorder.levels : [0.1]}
              color={colors.primary}
              barWidth={2.5}
              className="flex-1"
            />
          </View>
        ) : (
          <View className="min-h-10 flex-1 flex-row items-center rounded-2xl bg-secondary px-3 py-2">
            <TextInput
              ref={inputRef}
              value={value}
              onChangeText={(next) => {
                setValue(next)
                onTyping?.(next.trim().length > 0)
              }}
              placeholder="Message"
              placeholderTextColor={colors.mutedForeground}
              multiline
              maxLength={MAX_MESSAGE_LENGTH}
              className="max-h-28 flex-1 p-0 text-foreground"
              style={{ fontSize: 16, lineHeight: 20, textAlignVertical: "center" }}
              selectionColor={colors.primary}
              cursorColor={colors.primary}
              keyboardAppearance={dark ? "dark" : "light"}
            />
            {value.length === 0 && onSendMedia ? (
              <Pressable
                onPress={() => void openCamera()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Open camera"
                className="ms-1 items-center justify-center"
              >
                <Camera size={20} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        )}

        {recording ? (
          <Pressable
            onPress={() => void stopAndSend()}
            accessibilityRole="button"
            accessibilityLabel="Send voice message"
            className="h-10 w-10 items-center justify-center rounded-full bg-primary"
          >
            <SendHorizontal size={18} color={colors.primaryForeground} />
          </Pressable>
        ) : canSend ? (
          <Pressable
            onPress={() => void submit()}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            className="h-10 w-10 items-center justify-center rounded-full bg-primary"
          >
            <SendHorizontal size={18} color={colors.primaryForeground} />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void startRecording()}
            disabled={!onSendAudio || disabled}
            accessibilityRole="button"
            accessibilityLabel="Record voice message"
            className={`h-10 w-10 items-center justify-center rounded-full ${
              onSendAudio && !disabled ? "bg-primary" : "bg-secondary"
            }`}
          >
            <Mic
              size={18}
              color={onSendAudio && !disabled ? colors.primaryForeground : colors.mutedForeground}
            />
          </Pressable>
        )}
      </View>

      <AttachmentTray
        visible={trayOpen}
        actions={attachActions}
        onClose={() => setTrayOpen(false)}
      />
    </View>
  )
}
