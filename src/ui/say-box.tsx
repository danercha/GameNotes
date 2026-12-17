import { useMemo, useRef, useState } from "preact/hooks";
import type { GameEvent } from "../engine/types";
import { asNote, type ParseContext } from "../parser/parse";
import { store } from "../store";
import type { Player } from "../store/db";
import { ErrorLine, PlayerGrid, Sheet, useAction } from "./common";
import { describe, type NumberOf } from "./logic";
import { makeLogger, type LogOutcome } from "./say";

export const SAY_ID = "say";

/** Buttons and chips call this on pointer/mouse down so tapping them never closes the keyboard (O4). */
export function keepSayFocus(e: Event) {
  if (document.activeElement?.id === SAY_ID && (e.target as Element).closest("button")) e.preventDefault();
}

/**
 * "Tap and talk": tap the box, tap the keyboard mic, speak, tap Log (or return).
 * The words stay in the box until they are saved (D7).
 */
export function SayBox({
  gameId,
  context,
  onSaved,
}: {
  gameId: string;
  context: () => ParseContext;
  onSaved: (o: Extract<LogOutcome, { kind: "saved" }>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const contextRef = useRef(context);
  contextRef.current = context;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const log = useMemo(
    () =>
      makeLogger({
        read: () => input.current?.value ?? "",
        context: () => contextRef.current(),
        append: (payloads) => store.appendEvents(gameId, payloads),
      }),
    [gameId],
  );

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await log();
      if (outcome?.kind === "saved") {
        if (input.current) input.current.value = "";
        onSaved(outcome);
      }
    } catch (e) {
      setError(`${e instanceof Error ? e.message : String(e)} Tap Log to retry.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="say">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          id={SAY_ID}
          ref={input}
          type="text"
          enterKeyHint="send"
          autocomplete="off"
          autoCorrect="off"
          autoCapitalize="sentences"
          spellcheck={false}
          placeholder="Tap here, then the mic, and speak"
          aria-label="Tap and talk"
        />
        <button type="submit" class="big" disabled={busy}>{busy ? "…" : "Log"}</button>
      </form>
      <ErrorLine error={error} />
    </section>
  );
}

/** One card per Log tap: everything it saved, ✕ undoes all of it (D8). */
export function UndoCard({
  gameId,
  events,
  noteText,
  num,
  run,
  onDone,
}: {
  gameId: string;
  events: GameEvent[];
  /** Set when the words mentioned the other team: offers "It's a note". */
  noteText?: string;
  num: NumberOf;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  onDone: () => void;
}) {
  const tapId = events[0]!.tapId;
  return (
    <div class="card undo">
      <div class="undo-lines">{events.map((e) => <div key={e.id}>{describe(e.payload, num)}</div>)}</div>
      <span class="row">
        {noteText && (
          <button
            class="link"
            onClick={() =>
              run(async () => {
                await store.replaceTap(gameId, tapId, [{ type: "OPP_NOTE", text: noteText }]);
                onDone();
              })
            }
          >
            It's a note
          </button>
        )}
        <button
          class="link"
          onClick={() =>
            run(async () => {
              await store.setTapDeleted(tapId, true);
              onDone();
            })
          }
        >
          ✕ Undo
        </button>
      </span>
    </div>
  );
}

export type FixKind = "GOAL_FOR" | "GOAL_AGAINST" | "PENALTY_US" | "PENALTY_THEM";

/** Words the parser had to ask about. Answering fills in that same row (D11). */
export function NeedsReview({
  events,
  num,
  run,
  onFix,
}: {
  events: GameEvent[];
  num: NumberOf;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  onFix: (e: GameEvent, kind: FixKind) => void;
}) {
  if (events.length === 0) return null;
  return (
    <section class="review">
      <h2>Needs review</h2>
      {events.map((e) => {
        if (e.payload.type !== "UNRESOLVED") return null;
        const p = e.payload;
        return (
          <div key={e.id} class="card notice">
            <p>
              “{p.rawText}” — <b>{p.question}</b>
            </p>
            {p.candidates.map((c, i) => (
              <button key={i} onClick={() => run(() => store.editEvent(e.id, c))}>{describe(c, num)}</button>
            ))}
            <span class="row">
              <button class="link" onClick={() => onFix(e, "GOAL_FOR")}>Goal us…</button>
              <button class="link" onClick={() => onFix(e, "GOAL_AGAINST")}>Goal them…</button>
              <button class="link" onClick={() => onFix(e, "PENALTY_US")}>Penalty us…</button>
              <button class="link" onClick={() => onFix(e, "PENALTY_THEM")}>Penalty them…</button>
              <button class="link" onClick={() => run(() => store.editEvent(e.id, asNote(p.rawText)))}>It's a note</button>
              <button class="link" onClick={() => run(() => store.setDeleted(e.id, true))}>Delete</button>
            </span>
          </div>
        );
      })}
    </section>
  );
}

/** "#23?" — a spoken number not on the roster. Pick who it was, or add them. */
export function UnknownNumbers({
  gameId,
  numbers,
  players,
}: {
  gameId: string;
  numbers: number[];
  players: Player[];
}) {
  const [fixing, setFixing] = useState<number | null>(null);
  if (numbers.length === 0) return null;
  return (
    <section class="review">
      {numbers.map((n) => (
        <div key={n} class="card notice">
          <span>
            <b>#{n}?</b> isn't on your roster.
          </span>
          <button class="secondary" onClick={() => setFixing(n)}>Fix #{n}</button>
        </div>
      ))}
      {fixing !== null && <FixNumberSheet gameId={gameId} number={fixing} players={players} onClose={() => setFixing(null)} />}
    </section>
  );
}

function FixNumberSheet({ gameId, number, players, onClose }: { gameId: string; number: number; players: Player[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [position, setPosition] = useState<Player["position"]>("F");
  const { run, busy, error } = useAction();
  const fix = (who: Parameters<typeof store.resolveUnknownNumber>[2]) =>
    run(async () => {
      await store.resolveUnknownNumber(gameId, number, who);
      onClose();
    });
  return (
    <Sheet title={`Who is #${number}?`} onClose={onClose}>
      <h3>It was one of ours (misheard)</h3>
      <PlayerGrid players={players} selected={[]} onToggle={(id) => void fix(id)} />
      <h3>Or add #{number} to the roster</h3>
      <input value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="Name" />
      <div class="tabs">
        {(["F", "D", "G"] as const).map((p) => (
          <button key={p} class={position === p ? "on" : ""} onClick={() => setPosition(p)}>{p}</button>
        ))}
      </div>
      <button disabled={busy || !name.trim()} onClick={() => fix({ name: name.trim(), position })}>Add #{number}</button>
      <ErrorLine error={error} />
    </Sheet>
  );
}
