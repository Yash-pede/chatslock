import Animated, { FadeIn, FadeOut } from "react-native-reanimated"

/**
 * Transient tint over the bubble of a message that was jumped to. It is an
 * absolute overlay inside the bubble's bounds (never affects layout) that
 * fades in when the target is centered and fades out when the highlight ends.
 */
export function HighlightOverlay({ active, color }: { active: boolean; color: string }) {
  if (!active) return null

  return (
    <Animated.View
      pointerEvents="none"
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(450)}
      className="absolute inset-0 rounded-2xl"
      style={{ backgroundColor: color }}
    />
  )
}
