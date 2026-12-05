import { useEffect, useState } from "react"
import { AppState } from "react-native"

/** Local-calendar day key, DST-safe (no millisecond arithmetic). */
export function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

/**
 * Returns a value that changes on every local-midnight rollover, so components
 * that format timestamps relative to "today" re-render when the day changes.
 * Without this a screen left open past midnight keeps the previous day's format
 * (e.g. a time that should have become a date) until something else re-renders.
 */
export function useDayBoundary(): string {
  const [dayKey, setDayKey] = useState(() => localDayKey(new Date()))

  useEffect(() => {
    const check = () => {
      const next = localDayKey(new Date())
      setDayKey((current) => (current === next ? current : next))
    }

    // Poll a minute at a time; cheap and immune to clock/sleep edge cases.
    const interval = setInterval(check, 60_000)
    // Re-check immediately when the app returns to the foreground.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") check()
    })

    return () => {
      clearInterval(interval)
      sub.remove()
    }
  }, [])

  return dayKey
}
