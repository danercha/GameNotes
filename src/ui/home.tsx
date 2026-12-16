import { useEffect, useState } from "preact/hooks";
import { replay } from "../engine/replay";
import { store } from "../store";
import { shouldRemindBackup } from "../store/reminder";
import { go, href, useLive } from "./hooks";

export function Home() {
  const data = useLive(async () => {
    const [games, opponents] = await Promise.all([store.listGames(), store.listOpponents()]);
    const names = new Map(opponents.map((o) => [o.opponentId, o.name]));
    const rows = await Promise.all(
      games.map(async (g) => {
        const s = replay(await store.listEvents(g.gameId));
        return { ...g, opponent: names.get(g.opponentId) ?? "?", status: s.status, score: s.finalScore };
      }),
    );
    return rows;
  }, []);

  const live = data?.find((g) => g.status === "live");
  const [remind, setRemind] = useState(false);

  // "Back up now?" when data changed and the last backup is over a week old (D22).
  useEffect(() => {
    if (!data || !store.writable) return;
    void (async () => {
      const due = shouldRemindBackup({
        now: Date.now(),
        gameLive: Boolean(live),
        lastWriteAt: (await store.getMeta("lastWriteAt")) as number | undefined,
        lastBackupAt: (await store.getMeta("lastBackupAt")) as number | undefined,
        lastRemindedAt: (await store.getMeta("lastBackupRemindedAt")) as number | undefined,
      });
      if (due) {
        await store.setMeta("lastBackupRemindedAt", Date.now());
        setRemind(true);
      }
    })();
  }, [data === undefined, Boolean(live)]);

  return (
    <main>
      <header class="top">
        <span />
        <h1>Bench</h1>
        <span />
      </header>

      {remind && (
        <div class="card notice">
          <p>It's been a while since your last backup. Back up now?</p>
          <div class="row">
            <button onClick={() => go({ name: "backup" })}>Back up</button>
            <button class="secondary" onClick={() => setRemind(false)}>Later</button>
          </div>
        </div>
      )}

      {live && (
        <a class="card live" href={href({ name: "game", gameId: live.gameId })}>
          <b>Live: vs {live.opponent}</b>
          <span>{live.score.us}–{live.score.them} · Resume</span>
        </a>
      )}

      <nav class="actions">
        <button disabled={!store.writable || Boolean(live)} onClick={() => go({ name: "new-game" })}>New game</button>
        <button class="secondary" onClick={() => go({ name: "roster" })}>Roster</button>
        <button class="secondary" onClick={() => go({ name: "backup" })}>Backup</button>
      </nav>

      <h2>Games</h2>
      {data?.length === 0 && <p class="muted">No games yet. Add your roster, then start a new game.</p>}
      <ul class="list">
        {data?.map((g) => (
          <li key={g.gameId}>
            <a href={href({ name: g.status === "pregame" ? "pregame" : "game", gameId: g.gameId })}>
              <span>{g.date} · vs {g.opponent}</span>
              <span class="muted">{g.status === "pregame" ? "not started" : `${g.score.us}–${g.score.them}${g.status === "live" ? " live" : ""}`}</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
