import { useRegisterSW } from "virtual:pwa-register/preact";

// Shows "Update ready" only when no game is live; a waiting update otherwise
// applies the next time the app is fully closed and reopened (D17).
export function UpdatePrompt({ gameLive }: { gameLive: boolean }) {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh || gameLive) return null;

  return (
    <button class="update-banner" onClick={() => updateServiceWorker(true)}>
      Update ready — tap to update
    </button>
  );
}
