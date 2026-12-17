import type { EventPayload, PlayerId, PlayerRef } from "./types";

/** Points every "#23?" slot in an event at a roster player (the "#23?" fix-up). Unchanged events are returned as is. */
export function replaceUnknown(p: EventPayload, number: number, playerId: PlayerId): EventPayload {
  const hit = (r: PlayerRef) => "unknownNumber" in r && r.unknownNumber === number;
  const fix = (r: PlayerRef): PlayerRef => (hit(r) ? { playerId } : r);
  if (p.type === "GOAL_FOR" && (hit(p.scorer) || p.assists.some(hit))) return { ...p, scorer: fix(p.scorer), assists: p.assists.map(fix) };
  if (p.type === "PENALTY_US" && hit(p.player)) return { ...p, player: fix(p.player) };
  return p;
}
