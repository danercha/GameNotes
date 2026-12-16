import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { PlayerId } from "../engine/types";
import type { Player } from "../store/db";

export function Header({ title, back }: { title: string; back?: string }) {
  return (
    <header class="top">
      {back ? <a class="back" href={back}>‹ Back</a> : <span />}
      <h1>{title}</h1>
      <span />
    </header>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-head">
          <strong>{title}</strong>
          <button class="link" onClick={onClose}>Cancel</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Runs a store write and shows its error (e.g. "Not saved") instead of failing silently. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, clearError: () => setError(null) };
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? <p class="error" role="alert">Not saved — {error}</p> : null;
}

/** A grid of jersey numbers; `first` players are listed at the top (e.g. those on the ice). */
export function PlayerGrid({
  players,
  selected,
  onToggle,
  first = [],
}: {
  players: Player[];
  selected: PlayerId[];
  onToggle: (id: PlayerId) => void;
  first?: PlayerId[];
}) {
  const sorted = [...players].sort((a, b) => {
    const fa = first.includes(a.playerId) ? 0 : 1;
    const fb = first.includes(b.playerId) ? 0 : 1;
    return fa - fb || a.number - b.number;
  });
  return (
    <div class="grid">
      {sorted.map((p) => (
        <button
          key={p.playerId}
          class={`num ${selected.includes(p.playerId) ? "on" : ""} ${first.includes(p.playerId) ? "ice" : ""}`}
          onClick={() => onToggle(p.playerId)}
        >
          <b>{p.number}</b>
          <small>{p.name}</small>
        </button>
      ))}
    </div>
  );
}
