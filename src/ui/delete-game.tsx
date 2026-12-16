import { useState } from "preact/hooks";
import { store } from "../store";
import { ErrorLine, Sheet, useAction } from "./common";
import { go } from "./hooks";

/** "Delete this game" link plus a confirmation, for practice or test games. */
export function DeleteGame({ gameId, label }: { gameId: string; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const { run, busy, error } = useAction();
  if (!store.writable) return null;

  return (
    <>
      <button class="link danger" onClick={() => setConfirming(true)}>Delete this game</button>
      {confirming && (
        <Sheet title="Delete game?" onClose={() => setConfirming(false)}>
          <p>
            Delete <b>{label}</b> and everything logged in it? This can't be undone on the phone, though any backup you've
            saved still has it.
          </p>
          <button
            class="danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await store.deleteGame(gameId);
                go({ name: "home" });
              })
            }
          >
            Delete game
          </button>
          <button class="secondary" onClick={() => setConfirming(false)}>Keep it</button>
          <ErrorLine error={error} />
        </Sheet>
      )}
    </>
  );
}
