import * as Haptics from "expo-haptics"

// Sound is temporarily disabled: the expo-audio one-shot players only played the
// first sound after launch (replays were silent), and that cannot be verified
// without a device. Vibration alone is used for now. To re-enable audio, restore
// this block and call the player inside `playMessageFeedback`.
//
// import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio"
//
// const SOUND_SOURCE = {
//   sent: require("../../assets/files/notifications/msg_sent.mp3"),
//   received: require("../../assets/files/notifications/msg_received.mp3"),
// } as const
//
// const players: Record<MessageFeedback, AudioPlayer> = {
//   sent: createAudioPlayer(SOUND_SOURCE.sent),
//   received: createAudioPlayer(SOUND_SOURCE.received),
// }

export type MessageFeedback = "sent" | "received"

/** Both send and receive use the same success haptic. */
const OUTCOME: Record<MessageFeedback, Haptics.NotificationFeedbackType> = {
  sent: Haptics.NotificationFeedbackType.Success,
  received: Haptics.NotificationFeedbackType.Success,
}

/**
 * Haptic feedback for **sending or receiving a message only**. Sound is disabled
 * for now (see the block above); `kind` is kept so the right sound can be
 * restored later. This is the only feedback path in the app — no haptics on
 * typing, edits, deletes, or errors.
 */
export function playMessageFeedback(kind: MessageFeedback): void {
  void Haptics.notificationAsync(OUTCOME[kind]).catch(() => undefined)
}
