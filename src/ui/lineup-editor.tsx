import { useState } from "preact/hooks";
import type { Lineup, PlayerId } from "../engine/types";
import type { Player } from "../store/db";
import { PlayerGrid, Sheet } from "./common";
import type { NumberOf } from "./logic";

export interface Slot {
  label: string;
  max: number;
  ids: PlayerId[];
}

/** Pick players into one or more slots (e.g. forwards + defense for a PP unit or a custom line). */
export function SlotPicker({
  title,
  slots: initial,
  players,
  onSave,
  onClose,
  saveLabel = "Done",
}: {
  title: string;
  slots: Slot[];
  players: Player[];
  onSave: (slots: Slot[]) => void;
  onClose: () => void;
  saveLabel?: string;
}) {
  const [slots, setSlots] = useState(initial.map((s) => ({ ...s, ids: [...s.ids] })));
  const [active, setActive] = useState(0);
  const slot = slots[active]!;

  const toggle = (id: PlayerId) => {
    setSlots((prev) =>
      prev.map((s, i) => {
        const without = s.ids.filter((x) => x !== id);
        if (i !== active) return { ...s, ids: without };
        if (s.ids.includes(id)) return { ...s, ids: without };
        return s.ids.length >= s.max ? s : { ...s, ids: [...s.ids, id] };
      }),
    );
  };

  return (
    <Sheet title={title} onClose={onClose}>
      {slots.length > 1 && (
        <div class="tabs">
          {slots.map((s, i) => (
            <button key={s.label} class={i === active ? "on" : ""} onClick={() => setActive(i)}>
              {s.label} ({s.ids.length}/{s.max})
            </button>
          ))}
        </div>
      )}
      <PlayerGrid players={players} selected={slot.ids} onToggle={toggle} />
      <button onClick={() => onSave(slots)}>{saveLabel}</button>
    </Sheet>
  );
}

type Editing =
  | { kind: "line"; index: number }
  | { kind: "pair"; index: number }
  | { kind: "pp" | "pk"; index: number }
  | { kind: "goalie" };

/** Lines, D pairs, goalie and PP / PK units. Used before the game and for mid-game changes. */
export function LineupEditor({
  lineup,
  players,
  num,
  onChange,
}: {
  lineup: Lineup;
  players: Player[];
  num: NumberOf;
  onChange: (l: Lineup) => void;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const nums = (ids: PlayerId[]) => (ids.length ? ids.map(num).join(" ") : "—");
  const forwardsFirst = [...players].sort((a, b) => (a.position === "F" ? 0 : 1) - (b.position === "F" ? 0 : 1));
  const defenseFirst = [...players].sort((a, b) => (a.position === "D" ? 0 : 1) - (b.position === "D" ? 0 : 1));

  const picker = () => {
    if (!editing) return null;
    const close = () => setEditing(null);
    if (editing.kind === "goalie") {
      const goalies = [...players].sort((a, b) => (a.position === "G" ? 0 : 1) - (b.position === "G" ? 0 : 1));
      return (
        <SlotPicker
          title="Starting goalie"
          slots={[{ label: "Goalie", max: 1, ids: lineup.goalie ? [lineup.goalie] : [] }]}
          players={goalies}
          onClose={close}
          onSave={([s]) => {
            onChange({ ...lineup, goalie: s!.ids[0] ?? null });
            close();
          }}
        />
      );
    }
    if (editing.kind === "line") {
      const line = lineup.lines[editing.index]!;
      return (
        <SlotPicker
          title={line.name}
          slots={[{ label: "Forwards", max: 3, ids: line.forwards }]}
          players={forwardsFirst}
          onClose={close}
          onSave={([s]) => {
            onChange({ ...lineup, lines: lineup.lines.map((l, i) => (i === editing.index ? { ...l, forwards: s!.ids } : l)) });
            close();
          }}
        />
      );
    }
    if (editing.kind === "pair") {
      const pair = lineup.dPairs[editing.index]!;
      return (
        <SlotPicker
          title={pair.name}
          slots={[{ label: "Defense", max: 2, ids: pair.defense }]}
          players={defenseFirst}
          onClose={close}
          onSave={([s]) => {
            onChange({ ...lineup, dPairs: lineup.dPairs.map((d, i) => (i === editing.index ? { ...d, defense: s!.ids } : d)) });
            close();
          }}
        />
      );
    }
    const units = lineup[editing.kind];
    const unit = units[editing.index]!;
    const max = editing.kind === "pp" ? 3 : 2;
    return (
      <SlotPicker
        title={unit.name}
        slots={[
          { label: "Forwards", max, ids: unit.forwards },
          { label: "Defense", max: 2, ids: unit.defense },
        ]}
        players={players}
        onClose={close}
        onSave={([f, d]) => {
          const next = units.map((u, i) => (i === editing.index ? { ...u, forwards: f!.ids, defense: d!.ids } : u));
          onChange({ ...lineup, [editing.kind]: next });
          close();
        }}
      />
    );
  };

  return (
    <div class="lineup">
      <h3>Forwards</h3>
      {lineup.lines.map((l, i) => (
        <button key={l.name} class="unit" onClick={() => setEditing({ kind: "line", index: i })}>
          <b>{l.name}</b> {nums(l.forwards)}
        </button>
      ))}
      <h3>Defense</h3>
      {lineup.dPairs.map((d, i) => (
        <button key={d.name} class="unit" onClick={() => setEditing({ kind: "pair", index: i })}>
          <b>{d.name}</b> {nums(d.defense)}
        </button>
      ))}
      <h3>Goalie</h3>
      <button class="unit" onClick={() => setEditing({ kind: "goalie" })}>
        <b>G</b> {lineup.goalie ? num(lineup.goalie) : "—"}
      </button>
      <h3>Special teams</h3>
      {(["pp", "pk"] as const).map((kind) =>
        lineup[kind].map((u, i) => (
          <button key={u.name} class="unit" onClick={() => setEditing({ kind, index: i })}>
            <b>{u.name}</b> {nums(u.forwards)} / {nums(u.defense)}
          </button>
        )),
      )}
      {picker()}
    </div>
  );
}
