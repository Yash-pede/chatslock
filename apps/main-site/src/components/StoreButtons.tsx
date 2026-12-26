import { buildStoreUrl } from "../lib/app-links"

type StoreButtonsProps = {
  agentId?: string
}

/**
 * Google Play download badge. Uses the official artwork from Google
 * (`public/badges/google-play.png`) and the store's own link so the app is one
 * tap away on Android.
 */
export function StoreButtons({ agentId }: StoreButtonsProps) {
  const play = buildStoreUrl("android", agentId)

  return (
    <div className="store-badges">
      <a href={play} target="_blank" rel="noreferrer" aria-label="Get it on Google Play">
        <img
          className="store-badge store-badge--play"
          src="/badges/google-play.png"
          alt="Get it on Google Play"
          width={181}
          height={70}
        />
      </a>
    </div>
  )
}
