import type { EventPayload, GameEvent, GameState, Lineup, Period, PlayerId, PlayerRef } from "../engine/types";
import type { Player } from "../store/db";

export type RosterRow = Pick<Player, "number" | "name" | "position">;

/**
 * Reads a pasted roster, one player per line: "17 Smith F", "4, Park, D", "31 Lee G".
 * Position defaults to F. Lines without a leading number are reported, not guessed.
 */
export function parseRoster(text: string): { players: RosterRow[]; skipped: string[] } {
  const players: RosterRow[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^#?(\d{1,2})[\s,.\-]+(.+?)(?:[\s,]+([FDG]))?$/i);
    if (!m) {
      skipped.push(line);
      continue;
    }
    const name = m[2]!.replace(/[,\s]+$/, "").trim();
    players.push({ number: Number(m[1]), name, position: (m[3]?.toUpperCase() as RosterRow["position"]) ?? "F" });
  }
  return { players, skipped };
}

export function emptyLineup(): Lineup {
  return {
    lines: ["L1", "L2", "L3", "L4"].map((name) => ({ name, forwards: [] })),
    dPairs: ["D1", "D2", "D3"].map((name) => ({ name, defense: [] })),
    goalie: null,
    pp: ["PP1", "PP2"].map((name) => ({ name, forwards: [], defense: [] })),
    pk: ["PK1", "PK2"].map((name) => ({ name, forwards: [], defense: [] })),
  };
}

export type PeriodAction =
  | { label: string; payload: EventPayload }
  | { label: "Final"; final: true };

/** The period chip's choices for the current state (D6). */
export function periodActions(s: GameState): PeriodAction[] {
  if (s.status !== "live" || s.period === null) return [];
  if (!s.intermission) return [{ label: `End ${periodName(s.period)}`, payload: { type: "PERIOD_END", period: s.period } }];
  if (s.shootout) return [{ label: "Final", final: true }];
  if (s.period === 1 || s.period === 2) {
    const next = (s.period + 1) as Period;
    return [{ label: `Start ${periodName(next)}`, payload: { type: "PERIOD_START", period: next } }];
  }
  const actions: PeriodAction[] = [];
  if (s.period === 3) actions.push({ label: "Start OT", payload: { type: "PERIOD_START", period: "OT" } });
  actions.push(
    { label: "Shootout won", payload: { type: "SHOOTOUT", result: "won" } },
    { label: "Shootout lost", payload: { type: "SHOOTOUT", result: "lost" } },
    { label: "Final", final: true },
  );
  return actions;
}

export function periodName(p: Period): string {
  return p === "OT" ? "OT" : `P${p}`;
}

export type NumberOf = (id: PlayerId) => string;

export function numberLookup(players: Player[]): NumberOf {
  const byId = new Map(players.map((p) => [p.playerId, p.number]));
  return (id) => (byId.has(id) ? `#${byId.get(id)}` : "?");
}

function ref(r: PlayerRef, num: NumberOf): string {
  return "playerId" in r ? num(r.playerId) : `#${r.unknownNumber}?`;
}

/** One line per event for the event list and undo card. */
export function describe(p: EventPayload, num: NumberOf): string {
  switch (p.type) {
    case "GOAL_FOR": {
      const a = p.assists.map((x) => ref(x, num)).join(", ");
      return `Goal us ${ref(p.scorer, num)}${a ? ` (${a})` : ""}${p.strength && p.strength !== "EV" ? ` ${p.strength}` : ""}`;
    }
    case "GOAL_AGAINST":
      return `Goal them${p.oppNumber !== undefined ? ` #${p.oppNumber}` : ""}`;
    case "PENALTY_US":
      return `Penalty us ${ref(p.player, num)} ${p.infraction} ${p.minutes}'`;
    case "PENALTY_THEM":
      return `Penalty them #${p.oppNumber} ${p.infraction} ${p.minutes}'`;
    case "LINE_CHANGE":
      if (p.specialUnit) return `On: ${p.specialUnit}`;
      if (p.players) return `On: ${[...p.players.forwards, ...p.players.defense].map(num).join(" ")}`;
      if (p.goalie === null) return "Goalie pulled";
      if (p.goalie) return `Goalie ${num(p.goalie)}`;
      return `On: ${[p.forwardUnit, p.defenseUnit].filter(Boolean).join(" ")}`;
    case "STRENGTH":
      return p.strength === "EV" ? "Back to even" : `Strength ${p.strength}`;
    case "LINEUP_SET":
      return "Lines set";
    case "NOTE":
      return `Note: ${p.text}`;
    case "OPP_NOTE":
      return `Scout: ${p.text}`;
    case "PERIOD_START":
      return `Start ${periodName(p.period)}`;
    case "PERIOD_END":
      return `End ${periodName(p.period)}`;
    case "SHOOTOUT":
      return `Shootout ${p.result}`;
    case "GAME_END":
      return "Final";
    case "UNRESOLVED":
      return `Needs review: "${p.rawText}"`;
  }
}

/** Events that belong in the list (line changes and setup are shown too, so they can be fixed). */
export function visibleEvents(events: GameEvent[]): GameEvent[] {
  return [...events].sort((a, b) => b.seq - a.seq);
}

export const INFRACTIONS = [
  "tripping",
  "hooking",
  "slashing",
  "holding",
  "interference",
  "roughing",
  "high-sticking",
  "cross-checking",
  "too many men",
  "delay of game",
  "boarding",
  "unsportsmanlike",
  "other",
];
