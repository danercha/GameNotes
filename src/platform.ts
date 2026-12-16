import { useEffect, useState } from "preact/hooks";

/**
 * True when running as the installed Home Screen app (D4). A Safari tab has separate storage
 * that iOS may evict, so the app refuses to write there.
 */
export function isInstalled(): boolean {
  // Only the e2e build (`vite build --mode e2e`) sets this; the shipped build is checked to
  // contain no trace of it (scripts/check-no-e2e-override.ts), D16.
  if (import.meta.env.VITE_E2E_STANDALONE === "1") {
    console.info("bench-e2e-standalone-override");
    return true;
  }
  return detectStandalone(globalThis.window);
}

export function detectStandalone(w: { matchMedia?: (q: string) => { matches: boolean }; navigator?: unknown } | undefined): boolean {
  if (!w) return false;
  if (w.matchMedia?.("(display-mode: standalone)").matches) return true;
  return (w.navigator as { standalone?: boolean } | undefined)?.standalone === true;
}

/**
 * Keeps the screen on while `active` (a live game, D14). Returns false when the phone
 * doesn't support it, so the screen can show the Auto-Lock tip instead.
 */
export function useWakeLock(active: boolean): boolean {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  const [ok, setOk] = useState(supported);

  useEffect(() => {
    if (!active || !supported) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
        if (cancelled) await lock.release();
      } catch {
        setOk(false);
      }
    };
    // iOS drops the lock when the app goes to the background; ask again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [active, supported]);

  return ok;
}
