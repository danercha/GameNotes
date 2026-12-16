import { useState } from "preact/hooks";
import type { EventPayload, PlayerId } from "../engine/types";
import type { Player } from "../store/db";
import { PlayerGrid, Sheet } from "./common";
import { INFRACTIONS } from "./logic";

type Props<T extends EventPayload["type"]> = {
  players: Player[];
  onIce: PlayerId[];
  initial?: Extract<EventPayload, { type: T }>;
  onSave: (p: Extract<EventPayload, { type: T }>) => void;
  onClose: () => void;
};

const idOf = (r: { playerId: PlayerId } | { unknownNumber: number } | undefined) => (r && "playerId" in r ? r.playerId : undefined);

export function GoalForSheet({ players, onIce, initial, onSave, onClose }: Props<"GOAL_FOR">) {
  const [scorer, setScorer] = useState<PlayerId | undefined>(idOf(initial?.scorer));
  const [assists, setAssists] = useState<PlayerId[]>((initial?.assists ?? []).map(idOf).filter((x): x is PlayerId => Boolean(x)));
  const [step, setStep] = useState<"scorer" | "assists">(scorer ? "assists" : "scorer");

  const toggleAssist = (id: PlayerId) => {
    if (id === scorer) return;
    setAssists((a) => (a.includes(id) ? a.filter((x) => x !== id) : a.length >= 2 ? a : [...a, id]));
  };
  const save = () =>
    scorer &&
    onSave({
      type: "GOAL_FOR",
      scorer: { playerId: scorer },
      assists: assists.map((playerId) => ({ playerId })),
      ...(initial?.strength ? { strength: initial.strength } : {}),
    });

  return (
    <Sheet title="Goal us" onClose={onClose}>
      <div class="tabs">
        <button class={step === "scorer" ? "on" : ""} onClick={() => setStep("scorer")}>Scorer</button>
        <button class={step === "assists" ? "on" : ""} disabled={!scorer} onClick={() => setStep("assists")}>Assists ({assists.length}/2)</button>
      </div>
      {step === "scorer" ? (
        <PlayerGrid
          players={players}
          first={onIce}
          selected={scorer ? [scorer] : []}
          onToggle={(id) => {
            setScorer(id);
            setAssists((a) => a.filter((x) => x !== id));
            setStep("assists");
          }}
        />
      ) : (
        <PlayerGrid players={players.filter((p) => p.playerId !== scorer)} first={onIce} selected={assists} onToggle={toggleAssist} />
      )}
      <button disabled={!scorer} onClick={save}>Save goal</button>
    </Sheet>
  );
}

export function GoalAgainstSheet({ initial, onSave, onClose }: Props<"GOAL_AGAINST">) {
  const [num, setNum] = useState(initial?.oppNumber?.toString() ?? "");
  return (
    <Sheet title="Goal them" onClose={onClose}>
      <label>
        Their scorer's number (optional)
        <input inputMode="numeric" value={num} onInput={(e) => setNum(e.currentTarget.value.replace(/\D/g, ""))} />
      </label>
      <button
        onClick={() =>
          onSave({ type: "GOAL_AGAINST", ...(num ? { oppNumber: Number(num) } : {}), ...(initial?.strength ? { strength: initial.strength } : {}) })
        }
      >
        Save goal against
      </button>
    </Sheet>
  );
}

function PenaltyFields({
  infraction,
  setInfraction,
  minutes,
  setMinutes,
}: {
  infraction: string;
  setInfraction: (s: string) => void;
  minutes: number;
  setMinutes: (n: number) => void;
}) {
  return (
    <>
      <label>
        Infraction
        <select value={infraction} onChange={(e) => setInfraction(e.currentTarget.value)}>
          {INFRACTIONS.map((i) => <option key={i}>{i}</option>)}
        </select>
      </label>
      <div class="tabs">
        {[2, 4, 5, 10].map((m) => (
          <button key={m} class={minutes === m ? "on" : ""} onClick={() => setMinutes(m)}>{m} min</button>
        ))}
      </div>
    </>
  );
}

export function PenaltyUsSheet({ players, onIce, initial, onSave, onClose }: Props<"PENALTY_US">) {
  const [player, setPlayer] = useState<PlayerId | undefined>(idOf(initial?.player));
  const [infraction, setInfraction] = useState(initial?.infraction ?? INFRACTIONS[0]!);
  const [minutes, setMinutes] = useState(initial?.minutes ?? 2);
  return (
    <Sheet title="Penalty us" onClose={onClose}>
      <PlayerGrid players={players} first={onIce} selected={player ? [player] : []} onToggle={setPlayer} />
      <PenaltyFields infraction={infraction} setInfraction={setInfraction} minutes={minutes} setMinutes={setMinutes} />
      <button disabled={!player} onClick={() => player && onSave({ type: "PENALTY_US", player: { playerId: player }, infraction, minutes })}>
        Save penalty
      </button>
    </Sheet>
  );
}

export function PenaltyThemSheet({ initial, onSave, onClose }: Props<"PENALTY_THEM">) {
  const [num, setNum] = useState(initial?.oppNumber?.toString() ?? "");
  const [infraction, setInfraction] = useState(initial?.infraction ?? INFRACTIONS[0]!);
  const [minutes, setMinutes] = useState(initial?.minutes ?? 2);
  return (
    <Sheet title="Penalty them" onClose={onClose}>
      <label>
        Their player's number
        <input inputMode="numeric" value={num} onInput={(e) => setNum(e.currentTarget.value.replace(/\D/g, ""))} />
      </label>
      <PenaltyFields infraction={infraction} setInfraction={setInfraction} minutes={minutes} setMinutes={setMinutes} />
      <button disabled={!num} onClick={() => onSave({ type: "PENALTY_THEM", oppNumber: Number(num), infraction, minutes })}>
        Save penalty
      </button>
    </Sheet>
  );
}

/** Typed or dictated notes (keyboard mic). Opponent notes feed the scouting file. */
export function NoteSheet({
  initial,
  onSave,
  onClose,
}: {
  initial?: Extract<EventPayload, { type: "NOTE" | "OPP_NOTE" }>;
  onSave: (p: Extract<EventPayload, { type: "NOTE" | "OPP_NOTE" }>) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial?.text ?? "");
  const [type, setType] = useState<"NOTE" | "OPP_NOTE">(initial?.type ?? "OPP_NOTE");
  return (
    <Sheet title="Note" onClose={onClose}>
      <div class="tabs">
        <button class={type === "OPP_NOTE" ? "on" : ""} onClick={() => setType("OPP_NOTE")}>About them (scouting)</button>
        <button class={type === "NOTE" ? "on" : ""} onClick={() => setType("NOTE")}>Our team</button>
      </div>
      <textarea rows={3} autofocus value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="Type or tap the keyboard mic" />
      <button disabled={!text.trim()} onClick={() => onSave({ type, text: text.trim() })}>Save note</button>
    </Sheet>
  );
}
