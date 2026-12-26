import { RealtimeProvider, useRealtime, type RealtimeEvent } from "@repo/utils"
import { useProfile } from "@/context/profile/ProfileContext"

export { useRealtime, type RealtimeEvent }

/** Runs the channels while a session exists. */
export function RealtimeGate({ children }: { children: React.ReactNode }) {
  const { signedIn } = useProfile()
  return <RealtimeProvider active={signedIn}>{children}</RealtimeProvider>
}
