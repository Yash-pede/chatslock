import { StoreButtons } from "../components/StoreButtons"

/**
 * Decorative phone mockup for the hero. Pure CSS/JSX — no new content claims,
 * just the app's own shape: a header, a short encrypted exchange and the
 * end-to-end encryption note.
 */
function PhoneMockup() {
  return (
    <div className="phone">
      <div className="phone__screen">
        <div className="phone__appbar">
          <img className="phone__logo" src="/logo.png" alt="" />
          <span className="phone__appname">chatslock</span>
          <svg
            className="phone__lockicon"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>
        <div className="phone__chat">
          <div className="phone__bubble phone__bubble--in">
            Hey — I just sent you the invite link.
          </div>
          <div className="phone__bubble phone__bubble--out">Perfect. This stays between us.</div>
        </div>
        <div className="phone__seal">
          <svg
            viewBox="0 0 24 24"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          End-to-end encrypted
        </div>
      </div>
    </div>
  )
}

/**
 * chatslock.com — a private, encrypted chat app. That's it.
 */
export default function LandingPage() {
  return (
    <div className="page">
      <header className="site-header">
        <a className="brand" href="/">
          <img className="brand__logo" src="/logo.png" alt="" />
          chatslock
        </a>
        <nav className="site-nav">
          <a className="site-nav__cta" href="#get">
            Get the app
          </a>
        </nav>
      </header>

      <main className="hero">
        <div className="hero__copy">
          <p className="eyebrow">Private, encrypted messaging</p>
          <h1>Chat that stays locked.</h1>
          <p className="lede">
            chatslock is a secure messaging app. Every conversation is encrypted, end to end.
          </p>
          <div id="get">
            <StoreButtons />
            <p className="hint">Free on Google Play</p>
          </div>
        </div>

        <div className="hero__art" aria-hidden="true">
          <PhoneMockup />
        </div>
      </main>

      <footer className="site-footer">
        <span className="site-footer__brand">
          <img className="brand__logo brand__logo--sm" src="/logo.png" alt="" />
          chatslock
        </span>
        <span className="site-footer__links">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/delete-account">Delete account</a>
          <a href="/support">Support</a>
        </span>
      </footer>
    </div>
  )
}
