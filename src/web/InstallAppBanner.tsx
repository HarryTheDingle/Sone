import { useState } from "react";
import { DownloadIcon } from "./icons";

const DISMISSED_KEY = "sone.install.dismissed";

export const APP_LINKS = {
  apk: "https://github.com/HarryTheDingle/Sone/releases/latest/download/Sone.apk",
  ipa: "https://github.com/HarryTheDingle/Sone/releases/latest/download/Sone.ipa",
  source: "https://github.com/HarryTheDingle/Sone/releases/latest/download/source.json",
} as const;

type Platform = "ios" | "android" | "desktop";

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  return "desktop";
}

function isDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

async function copySource(say: (msg: string) => void) {
  try {
    await navigator.clipboard.writeText(APP_LINKS.source);
    say("Copied BariStore / AltStore source URL.");
  } catch {
    say(APP_LINKS.source);
  }
}

export function InstallAppBanner({ say }: { say(msg: string): void }) {
  const [dismissed, setDismissed] = useState(isDismissed);
  if (dismissed) return null;

  const platform = detectPlatform();

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Ignore storage errors.
    }
  }

  return (
    <aside className="install-banner" aria-label="Install Sone app">
      <div className="install-banner-text">
        <strong>Get the Sone app</strong>
        <span>
          {platform === "ios"
            ? "Install the iOS app via IPA or BariStore for offline downloads, Read Along, and lock-screen controls."
            : platform === "android"
              ? "Install the Android APK for background playback, offline downloads, and Read Along."
              : "Listening on your phone? Install the native Sone app via IPA (iOS) or APK (Android)."}
        </span>
      </div>
      <div className="install-banner-actions">
        {platform === "ios" && (
          <>
            <a className="primary" href={APP_LINKS.ipa} rel="noopener">
              <DownloadIcon />
              Download IPA
            </a>
            <button type="button" className="secondary" onClick={() => void copySource(say)}>
              Copy BariStore source
            </button>
          </>
        )}
        {platform === "android" && (
          <a className="primary" href={APP_LINKS.apk} rel="noopener">
            <DownloadIcon />
            Download APK
          </a>
        )}
        {platform === "desktop" && (
          <>
            <a className="primary" href={APP_LINKS.ipa} rel="noopener">
              <DownloadIcon />
              iOS (IPA)
            </a>
            <a className="secondary" href={APP_LINKS.apk} rel="noopener">
              <DownloadIcon />
              Android (APK)
            </a>
            <button type="button" className="secondary" onClick={() => void copySource(say)}>
              BariStore source
            </button>
          </>
        )}
        <button type="button" className="install-dismiss" aria-label="Dismiss install prompt" onClick={dismiss}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </aside>
  );
}

export function InstallAppCard({ say }: { say(msg: string): void }) {
  return (
    <div className="profile-card">
      <h2>Get the Phone App</h2>
      <p className="profile-desc">
        Install Sone natively on iPhone (IPA / BariStore) or Android (APK) for offline listening, Bluetooth car
        controls, and Read Along.
      </p>
      <div className="install-card-actions">
        <a className="primary" href={APP_LINKS.ipa} rel="noopener">
          <DownloadIcon />
          Download iOS (IPA)
        </a>
        <a className="secondary" href={APP_LINKS.apk} rel="noopener">
          <DownloadIcon />
          Download Android (APK)
        </a>
        <button type="button" className="secondary" onClick={() => void copySource(say)}>
          Copy BariStore source
        </button>
      </div>
    </div>
  );
}
