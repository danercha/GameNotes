import { useState } from "preact/hooks";
import { store } from "../store";
import { ErrorLine, Header, useAction } from "./common";
import { useLive } from "./hooks";
import { parseRoster } from "./logic";

export function Roster() {
  const players = useLive(() => store.listPlayers(), []);
  const [text, setText] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const { run, busy, error } = useAction();

  const add = () =>
    run(async () => {
      const parsed = parseRoster(text);
      await store.upsertPlayers(parsed.players);
      setSkipped(parsed.skipped);
      setText("");
    });

  return (
    <main>
      <Header title="Roster" back="#/" />
      <p class="muted">Paste or type one player per line: number, name, position (F, D or G). Example: <code>17 Smith F</code></p>
      <textarea rows={6} value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder={"17 Smith F\n4 Park D\n31 Lee G"} />
      <button disabled={!store.writable || busy || !text.trim()} onClick={add}>Add players</button>
      <ErrorLine error={error} />
      {skipped.length > 0 && <p class="error">Couldn't read: {skipped.join(" · ")}</p>}

      <ul class="list">
        {players?.map((p) => (
          <li key={p.playerId} class={p.active ? "" : "inactive"}>
            <span><b>#{p.number}</b> {p.name} <span class="muted">{p.position}</span></span>
            <button class="link" disabled={!store.writable} onClick={() => run(() => store.setPlayerActive(p.playerId, !p.active))}>
              {p.active ? "Remove" : "Restore"}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
