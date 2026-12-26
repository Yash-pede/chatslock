// Build-time env reference: Metro/Expo inlines `process.env.EXPO_PUBLIC_*` in
// app bundles. This declaration exists only for this package's own typecheck —
// it is intentionally not exported, so consumer programs keep their own typing.
declare const process: {
  env: Record<string, string | undefined>
}
