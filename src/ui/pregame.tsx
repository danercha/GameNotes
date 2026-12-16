import { useEffect, useState } from "preact/hooks";
import type { Lineup } from "../engine/types";
import { store } from "../store";
import { ErrorLine, Header, useAction } from "./common";
import { DeleteGame } from "./delete-game";
import { go, useLive } from "./hooks";
import { LineupEditor } from "./lineup-editor";
import { emptyLineup, numberLookup } from "./logic";

export function NewGame() {
  const opponents = useLive(() => store.listOpponents(), []);
  const [date, setDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [opponent, setOpponent] = useState("");
  const { run, busy, error } = useAction();

  const create = () =>
    run(async () => {
      const opp = await store.findOrCreateOpponent(opponent);
      const game = await store.createGame(date, opp.opponentId);
      go({ name: "pregame", gameId: game.gameId });
    });

  return (
    <main>
      <Header title="New game" back="#/" />
      <label>
        Date
        <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
      </label>
      <label>
        Opponent
        <input
          list="opponents"
          value={opponent}
          placeholder="Northside Hawks"
          autocomplete="off"
          onInput={(e) => setOpponent(e.currentTarget.value)}
        />
      </label>
      {/* Picking an existing name keeps the scouting file in one place. */}
      <datalist id="opponents">
        {opponents?.flatMap((o) => [o.name, ...o.aliases]).map((n) => <option key={n} value={n} />)}
      </datalist>
      <button disabled={busy || !date || !opponent.trim()} onClick={create}>Set lines</button>
      <ErrorLine error={error} />
    </main>
  );
}

export function Pregame({ gameId }: { gameId: string }) {
  const players = useLive(() => store.listPlayers(), []);
  const info = useLive(async () => {
    const game = await store.db.games.get(gameId);
    const opp = game && (await store.db.opponents.get(game.opponentId));
    return { game, opponent: opp?.name ?? "?" };
  }, [gameId]);
  const [lineup, setLineup] = useState<Lineup | null>(null);
  const { run, busy, error } = useAction();

  // Starting lines come from the last game's final lineup (D19).
  useEffect(() => {
    void store.getLineTemplate().then((t) => setLineup(t ?? emptyLineup()));
  }, []);

  if (!players || !lineup || !info) return <main><p class="muted">Loading…</p></main>;
  const active = players.filter((p) => p.active);
  const num = numberLookup(players);

  const start = () =>
    run(async () => {
      await store.startGame(gameId, lineup);
      go({ name: "game", gameId });
    });

  return (
    <main>
      <Header title={`vs ${info.opponent}`} back="#/" />
      <p class="muted">{info.game?.date} · tap a line to change it</p>
      {active.length === 0 && <p class="error">Add your roster first.</p>}
      <LineupEditor lineup={lineup} players={active} num={num} onChange={setLineup} />
      <button class="big" disabled={!store.writable || busy} onClick={start}>Start game ▶</button>
      <ErrorLine error={error} />
      <DeleteGame gameId={gameId} label={`vs ${info.opponent}`} />
    </main>
  );
}
