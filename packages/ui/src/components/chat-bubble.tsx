import React from "react"
import { View, Text as RNText } from "react-native"
import Animated, { FadeIn, FadeOut } from "react-native-reanimated"
import { cva, type VariantProps } from "class-variance-authority"
import { Check, CheckCheck, CornerUpRight, Pin } from "lucide-react-native"
import { cn } from "../lib/utils"
import { radius } from "../lib/radius"
import { useThemeColors } from "./theme-provider"

const bubbleVariants = cva("max-w-[80%] px-3.5 py-2", {
  variants: {
    variant: {
      sent: "self-end bg-primary rounded-br-sm",
      received: "self-start bg-secondary rounded-bl-sm",
    },
  },
  defaultVariants: { variant: "received" },
})

const textVariants = cva("text-base leading-5", {
  variants: {
    variant: {
      sent: "text-primary-foreground",
      received: "text-secondary-foreground",
    },
  },
  defaultVariants: { variant: "received" },
})

export type ChatBubbleStatus = "sending" | "sent" | "delivered" | "read" | "failed"

export interface ChatBubbleProps
  extends React.ComponentPropsWithoutRef<typeof View>, VariantProps<typeof bubbleVariants> {
  className?: string
  textClassName?: string
  children: React.ReactNode
  timestamp?: string
  status?: ChatBubbleStatus
  /** Shows a small filled pin beside the timestamp. */
  starred?: boolean
  /** Shows a muted "Forwarded" tag at the top of the bubble content. */
  isForwarded?: boolean
  /** Quoted message block rendered above the content (replies). */
  replyPreview?: React.ReactNode
  /** When set, briefly tints the bubble background (reply-jump highlight). */
  highlightColor?: string
}

/** AniUI chat bubble: sent (primary, right) and received (secondary, left). */
export function ChatBubble({
  variant,
  className,
  textClassName,
  children,
  timestamp,
  status,
  starred = false,
  isForwarded = false,
  replyPreview,
  highlightColor,
  ...props
}: ChatBubbleProps) {
  const isSent = variant === "sent"
  const colors = useThemeColors()
  const forwardedColor = isSent ? `${colors.primaryForeground}99` : colors.mutedForeground
  // Ticks sit on the blue sent bubble, so they are always white to stay visible.
  const TICK_COLOR = "#ffffff"

  return (
    <View className={cn(bubbleVariants({ variant }), radius.surface, className)} {...props}>
      {/*{isForwarded ? (
        <View className="mb-0.5 flex-row items-center gap-1">
          <CornerUpRight size={12} color={forwardedColor} />
          <RNText
            className={cn(
              "text-[11px] font-medium",
              isSent ? "text-primary-foreground/60" : "text-muted-foreground",
            )}
          >
            Forwarded
          </RNText>
        </View>
      ) : null}*/}
      {replyPreview}
      {typeof children === "string" ? (
        <RNText className={cn(textVariants({ variant }), textClassName)}>{children}</RNText>
      ) : (
        children
      )}
      {timestamp || status ? (
        <View
          className={cn("mt-1 flex-row items-center gap-1", isSent ? "self-end" : "self-start")}
        >
          {timestamp ? (
            <RNText
              className={cn(
                "text-[10px]",
                isSent ? "text-primary-foreground/60" : "text-muted-foreground",
              )}
            >
              {timestamp}
            </RNText>
          ) : null}
          {starred ? (
            <Pin
              size={10}
              color={isSent ? `${colors.primaryForeground}99` : colors.mutedForeground}
              fill={isSent ? `${colors.primaryForeground}99` : colors.mutedForeground}
            />
          ) : null}
          {status && isSent ? (
            status === "read" ? (
              <CheckCheck size={14} strokeWidth={2} color={TICK_COLOR} />
            ) : status === "delivered" || status === "sent" ? (
              <Check size={14} strokeWidth={2} color={TICK_COLOR} />
            ) : status === "failed" ? (
              <CheckCheck size={14} strokeWidth={2} color={colors.destructive} />
            ) : null
          ) : null}
        </View>
      ) : null}
      {highlightColor ? (
        <Animated.View
          pointerEvents="none"
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(450)}
          className="absolute inset-0 rounded-2xl"
          style={{ backgroundColor: highlightColor }}
        />
      ) : null}
    </View>
  )
}
