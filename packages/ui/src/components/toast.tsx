import React, { createContext, useCallback, useContext, useState } from "react"
import { View, Text, Pressable } from "react-native"
import Animated, { FadeIn, FadeOut } from "react-native-reanimated"
import { cn } from "../lib/utils"
import { Platform } from "react-native"

type ToastVariant = "default" | "destructive" | "success"
type ToastData = { id: string; title: string; description?: string; variant?: ToastVariant }

const ToastContext = createContext<{
  toast: (data: Omit<ToastData, "id">) => void
}>({ toast: () => {} })

export function useToast() {
  return useContext(ToastContext)
}

export interface ToastProviderProps {
  children: React.ReactNode
}

/** At most this many toasts on screen; a newer one pushes out the oldest. */
const MAX_TOASTS = 3

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastData[]>([])

  const toast = useCallback((data: Omit<ToastData, "id">) => {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    // Keep only the newest `MAX_TOASTS`, dropping the oldest when full.
    setToasts((prev) => [...prev, { ...data, id }].slice(-MAX_TOASTS))
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3000)
  }, [])

  const dismiss = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id))

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <View
        className={`absolute top-14 gap-2 z-50 ${Platform.OS === "web" ? "max-w-[40%] right-4" : "left-4 right-4"}`}
        pointerEvents="box-none"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} data={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </View>
    </ToastContext.Provider>
  )
}

const variantStyles: Record<ToastVariant, string> = {
  default: "bg-card border-border",
  destructive: "bg-destructive border-destructive",
  success: "bg-green-600 border-green-600",
}

function ToastItem({ data, onDismiss }: { data: ToastData; onDismiss: () => void }) {
  const variant = data.variant ?? "default"
  const isDefault = variant === "default"

  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)}>
      <Pressable
        className={cn("rounded-lg border p-4 shadow-lg", variantStyles[variant])}
        onPress={onDismiss}
        accessible={true}
        accessibilityRole="alert"
      >
        <Text className={cn("text-sm font-semibold", isDefault ? "text-foreground" : "text-white")}>
          {data.title}
        </Text>
        {data.description && (
          <Text
            className={cn("text-xs mt-1", isDefault ? "text-muted-foreground" : "text-white/80")}
          >
            {data.description}
          </Text>
        )}
      </Pressable>
    </Animated.View>
  )
}
