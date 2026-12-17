import { useEffect, useState } from "preact/hooks";
import { replay, shiftElapsed } from "../engine/replay";
import type { EventPayload, GameEvent, GameState, Lineup } from "../engine/types";
import { useWakeLock } from "../platform";
import { store } from "../store";
import type { Player } from "../store/db";
import { ErrorLine, Header, Sheet, useAction } from "./common";
import { go, useLive, useTick } from "./hooks";
import { LineupEditor, SlotPicker } from "./lineup-editor";
import { describe, numberLookup, periodActions, periodName, visibleEvents, type NumberOf } from "./logic";
import { DeleteGame } from "./delete-game";
import { GoalAgainstSheet, GoalForSheet, NoteSheet, PenaltyThemSheet, PenaltyUsSheet } from "./sheets";
import { keepSayFocus, NeedsReview, SayBox, UndoCard, UnknownNumbers } from "./say-box";

type Open =
  | { kind: "GOAL_FOR" | "GOAL_AGAINST" | "PENALTY_US" | "PENALTY_THEM" | "NOTE"; edit?: GameEvent }
  | { kind: "period" | "strength" | "custom" | "lines" | "backup" };

export function GameScreen({ gameId }: { gameId: string }) {
  const events = useLive(() => store.listEvents(gameId), [gameId]);
  const players = useLive(() => store.listPlayers(), []);
  const opponent = useLive(async () => {
    const g = await store.db.games.get(gameId);
    return g ? ((await store.db.opponents.get(g.opponentId))?.name ?? "?") : "?";
  }, [gameId]);

  const [open, setOpen] = useState<Open | null>(null);
  const [undo, setUndo] = useState<{ events: GameEvent[]; noteText?: string } | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const { run, busy, error } = useAction();

  const state = events ? replay(events) : null;
  const live = state?.status === "live";
  const wakeOk = useWakeLock(live);
  const now = useTick(1000, live);

  // The undo card is an undo window, not a save step: the entry is already saved (D7).
  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(id);
  }, [undo]);

  if (!events || !players || !state) return <main><p class="muted">Loading…</p></main>;
  const active = players.filter((p) => p.active);
  const num = numberLookup(players);
  const onIceIds = [...state.onIce.forwards, ...state.onIce.defense];

  const log = (payloads: EventPayload[]) =>
    run(async () => {
      const saved = await store.appendEvents(gameId, payloads);
      setOpen(null);
      setUndo({ events: saved });
    });

  const save = (payload: EventPayload) => {
    const edit = open && "edit" in open ? open.edit : undefined;
    if (edit) {
      void run(async () => {
        await store.editEvent(edit.id, payload);
        setOpen(null);
      });
    } else void log([payload]);
  };

  const finish = () =>
    run(async () => {
      await store.finishGame(gameId);
      setOpen({ kind: "backup" });
    });

  const suggestion = state.suggestion && state.suggestion.forEventId !== dismissed ? state.suggestion : null;
  const editing = open && "edit" in open ? open.edit : undefined;
  const writable = store.writable && state.status !== "final";

  return (
    <main class="game" onPointerDown={keepSayFocus} onMouseDown={keepSayFocus}>
      <Header title={`vs ${opponent}`} back="#/" />

      <section class="scorebar">
        <div class="score">
          <span>US {state.finalScore.us}</span>
          <span>{state.finalScore.them} THEM</span>
        </div>
        <button class="chip" disabled={!writable || periodActions(state).length === 0} onClick={() => setOpen({ kind: "period" })}>
          {state.status === "final" ? "Final" : state.period === null ? "—" : `${periodName(state.period)}${state.intermission ? " ended" : ""}`}
        </button>
        <button class={`chip strength ${state.onIce.strength}`} disabled={!writable} onClick={() => setOpen({ kind: "strength" })}>
          {state.onIce.strength}
        </button>
      </section>

      {writable && live && (
        <SayBox
          gameId={gameId}
          context={() => ({
            roster: active.map((p) => ({ playerId: p.playerId, number: p.number })),
            lineup: state.lineup,
            period: state.period,
            intermission: state.intermission,
          })}
          onSaved={({ saved, result, text }) => {
            const allNotes = saved.every((e) => e.payload.type === "OPP_NOTE" || e.payload.type === "NOTE");
            setUndo({ events: saved, ...(result.opponentWords && !allNotes ? { noteText: text } : {}) });
          }}
        />
      )}

      {undo && <UndoCard gameId={gameId} events={undo.events} noteText={undo.noteText} num={num} run={run} onDone={() => setUndo(null)} />}

      {store.writable && (
        <>
          <NeedsReview events={state.needsReview} num={num} run={run} onFix={(e, kind) => setOpen({ kind, edit: e })} />
          <UnknownNumbers gameId={gameId} numbers={state.unknownNumbers.map((u) => u.number)} players={active} />
        </>
      )}

      {live && !wakeOk && <WakeTip />}

      {suggestion && writable && (
        <div class="card suggestion">
          {suggestion.value.kind === "BACK_TO_EVEN" ? (
            <>
              <span>Back to even?</span>
              <button onClick={() => log([{ type: "STRENGTH", strength: "EV" }])}>EV</button>
            </>
          ) : (
            <>
              <span>{suggestion.value.kind === "GO_PK" ? "Go PK?" : "Go PP?"}</span>
              {suggestion.value.units.map((u) => (
                <button key={u} onClick={() => log([{ type: "LINE_CHANGE", specialUnit: u }])}>{u}</button>
              ))}
            </>
          )}
          <button class="link" onClick={() => setDismissed(state.suggestion!.forEventId)}>✕</button>
        </div>
      )}

      <OnIce state={state} num={num} now={now} />

      {writable && state.lineup && (
        <section class="chips">
          <div class="chip-row">
            {state.lineup.lines.map((l) => (
              <button key={l.name} class="chip" onClick={() => log([{ type: "LINE_CHANGE", forwardUnit: l.name }])}>{l.name}</button>
            ))}
            <button class="chip" onClick={() => setOpen({ kind: "custom" })}>Custom</button>
          </div>
          <div class="chip-row">
            {state.lineup.dPairs.map((d) => (
              <button key={d.name} class="chip" onClick={() => log([{ type: "LINE_CHANGE", defenseUnit: d.name }])}>{d.name}</button>
            ))}
          </div>
          <div class="chip-row">
            {[...state.lineup.pp, ...state.lineup.pk].map((u) => (
              <button key={u.name} class="chip special" onClick={() => log([{ type: "LINE_CHANGE", specialUnit: u.name }])}>{u.name}</button>
            ))}
            {state.onIce.goalie !== null ? (
              <button class="chip" onClick={() => log([{ type: "LINE_CHANGE", goalie: null }])}>Pull goalie</button>
            ) : (
              <button class="chip" onClick={() => log([{ type: "LINE_CHANGE", goalie: state.lineup!.goalie }])}>Goalie back</button>
            )}
          </div>
        </section>
      )}

      {writable && (
        <section class="entry">
          <button onClick={() => setOpen({ kind: "GOAL_FOR" })}>Goal us</button>
          <button onClick={() => setOpen({ kind: "GOAL_AGAINST" })}>Goal them</button>
          <button class="secondary" onClick={() => setOpen({ kind: "PENALTY_US" })}>Penalty us</button>
          <button class="secondary" onClick={() => setOpen({ kind: "PENALTY_THEM" })}>Penalty them</button>
          <button class="secondary" onClick={() => setOpen({ kind: "NOTE" })}>Note</button>
          <button class="secondary" onClick={() => setOpen({ kind: "lines" })}>Edit lines</button>
        </section>
      )}

      <ErrorLine error={error} />


      {state.status === "final" && <BoxScore state={state} players={players} />}

      <EventList events={events} num={num} writable={writable} onEdit={(e) => setOpen({ kind: e.payload.type as "NOTE", edit: e })} run={run} />

      <DeleteGame gameId={gameId} label={`vs ${opponent}`} />

      {open?.kind === "GOAL_FOR" && (
        <GoalForSheet players={active} onIce={onIceIds} initial={editing?.payload as never} onSave={save} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "GOAL_AGAINST" && <GoalAgainstSheet players={active} onIce={onIceIds} initial={editing?.payload as never} onSave={save} onClose={() => setOpen(null)} />}
      {open?.kind === "PENALTY_US" && <PenaltyUsSheet players={active} onIce={onIceIds} initial={editing?.payload as never} onSave={save} onClose={() => setOpen(null)} />}
      {open?.kind === "PENALTY_THEM" && <PenaltyThemSheet players={active} onIce={onIceIds} initial={editing?.payload as never} onSave={save} onClose={() => setOpen(null)} />}
      {(open?.kind === "NOTE" || (open && "edit" in open && open.edit?.payload.type === "OPP_NOTE")) && (
        <NoteSheet initial={editing?.payload as never} onSave={save} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "period" && (
        <Sheet title="Period" onClose={() => setOpen(null)}>
          {periodActions(state).map((a) => (
            <button key={a.label} disabled={busy} onClick={() => ("final" in a ? finish() : log([a.payload]))}>{a.label}</button>
          ))}
        </Sheet>
      )}
      {open?.kind === "strength" && (
        <Sheet title="Strength" onClose={() => setOpen(null)}>
          {(["EV", "PP", "PK"] as const).map((s) => (
            <button key={s} class={state.onIce.strength === s ? "on" : "secondary"} onClick={() => log([{ type: "STRENGTH", strength: s }])}>{s}</button>
          ))}
        </Sheet>
      )}
      {open?.kind === "custom" && (
        <SlotPicker
          title="Who's on the ice"
          saveLabel="Put them on"
          slots={[
            { label: "Forwards", max: 3, ids: state.onIce.forwards },
            { label: "Defense", max: 2, ids: state.onIce.defense },
          ]}
          players={active}
          onClose={() => setOpen(null)}
          onSave={([f, d]) => log([{ type: "LINE_CHANGE", players: { forwards: f!.ids, defense: d!.ids } }])}
        />
      )}
      {open?.kind === "lines" && state.lineup && (
        <EditLines lineup={state.lineup} players={active} num={num} onSave={(l) => log([{ type: "LINEUP_SET", lineup: l }])} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "backup" && (
        <Sheet title="Game over" onClose={() => go({ name: "home" })}>
          <p>Back up now? It saves every game to Files or iCloud.</p>
          <button onClick={() => go({ name: "backup" })}>Back up</button>
        </Sheet>
      )}
    </main>
  );
}

function OnIce({ state, num, now }: { state: GameState; num: NumberOf; now: number }) {
  const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
  const nums = (ids: string[]) => (ids.length ? ids.map(num).join(" ") : "—");
  return (
    <section class="onice">
      <div>
        <small>FWD</small> {nums(state.onIce.forwards)}
        <span class="timer">{state.onIce.forwards.length ? mmss(shiftElapsed(state.shift.forwards, now)) : ""}</span>
      </div>
      <div>
        <small>D</small> {nums(state.onIce.defense)}
        <span class="timer">{state.onIce.defense.length ? mmss(shiftElapsed(state.shift.defense, now)) : ""}</span>
      </div>
      <div>
        <small>G</small> {state.onIce.goalie ? num(state.onIce.goalie) : "empty net"}
      </div>
    </section>
  );
}

function EditLines({ lineup, players, num, onSave, onClose }: { lineup: Lineup; players: Player[]; num: NumberOf; onSave: (l: Lineup) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(lineup);
  return (
    <Sheet title="Edit lines" onClose={onClose}>
      <LineupEditor lineup={draft} players={players} num={num} onChange={setDraft} />
      <button onClick={() => onSave(draft)}>Save lines</button>
    </Sheet>
  );
}

function EventList({
  events,
  num,
  writable,
  onEdit,
  run,
}: {
  events: GameEvent[];
  num: NumberOf;
  writable: boolean;
  onEdit: (e: GameEvent) => void;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const editable = new Set(["GOAL_FOR", "GOAL_AGAINST", "PENALTY_US", "PENALTY_THEM", "NOTE", "OPP_NOTE"]);
  return (
    <section>
      <h2>Events</h2>
      <ul class="list events">
        {visibleEvents(events).map((e) => (
          <li key={e.id} class={e.deleted ? "deleted" : ""}>
            <span>
              <small class="muted">{e.period === "OT" ? "OT" : `P${e.period}`} {new Date(e.wallTime).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small>{" "}
              {describe(e.payload, num)}
            </span>
            {writable && (
              <span class="row">
                {!e.deleted && editable.has(e.payload.type) && <button class="link" onClick={() => onEdit(e)}>Edit</button>}
                <button class="link" onClick={() => run(() => store.setDeleted(e.id, !e.deleted))}>{e.deleted ? "Restore" : "Delete"}</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function BoxScore({ state, players }: { state: GameState; players: Player[] }) {
  const rows = players
    .filter((p) => state.players[p.playerId])
    .map((p) => ({ p, l: state.players[p.playerId]! }))
    .sort((a, b) => b.l.points - a.l.points || a.p.number - b.p.number);
  return (
    <section>
      <h2>Box score</h2>
      <table class="box">
        <thead>
          <tr><th>#</th><th>Player</th><th>G</th><th>A</th><th>P</th><th>PIM</th><th>+/-</th></tr>
        </thead>
        <tbody>
          {rows.map(({ p, l }) => (
            <tr key={p.playerId}>
              <td>{p.number}</td><td>{p.name}</td><td>{l.goals}</td><td>{l.assists}</td><td>{l.points}</td><td>{l.pim}</td>
              <td>{l.plusMinus > 0 ? `+${l.plusMinus}` : l.plusMinus}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted">Penalty minutes: us {state.pim.us}, them {state.pim.them}{state.shootout ? ` · Shootout ${state.shootout}` : ""}</p>
    </section>
  );
}

function WakeTip() {
  const key = "bench-wake-tip-seen";
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  if (seen) return null;
  return (
    <div class="card notice">
      <p>Your phone may lock during the game. Tip: set Settings → Display &amp; Brightness → Auto-Lock to Never while coaching.</p>
      <button
        class="secondary"
        onClick={() => {
          try {
            localStorage.setItem(key, "1");
          } catch {}
          setSeen(true);
        }}
      >
        Got it
      </button>
    </div>
  );
}
