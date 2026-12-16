// Domain types shared by the engine, store, parser and screens.
// The parser must produce these types; never redeclare them elsewhere.

export type PlayerId = string;
export type Strength = "EV" | "PP" | "PK";
export type Period = 1 | 2 | 3 | "OT";

/** A player slot: a roster player, or a spoken number not on the roster yet ("#23?"). */
export type PlayerRef = { playerId: PlayerId } | { unknownNumber: number };

export interface ForwardLine {
  name: string; // "L1"
  forwards: PlayerId[];
}
export interface DefensePair {
  name: string; // "D1"
  defense: PlayerId[];
}
export interface SpecialUnit {
  name: string; // "PP1", "PK2"
  forwards: PlayerId[];
  defense: PlayerId[];
}

export interface Lineup {
  lines: ForwardLine[];
  dPairs: DefensePair[];
  goalie: PlayerId | null;
  pp: SpecialUnit[];
  pk: SpecialUnit[];
}

export type EventPayload =
  | { type: "LINEUP_SET"; lineup: Lineup }
  | {
      type: "LINE_CHANGE";
      forwardUnit?: string;
      defenseUnit?: string;
      /** A PP/PK unit replaces all skaters and sets strength (D18). */
      specialUnit?: string;
      /** null = goalie pulled (empty net). */
      goalie?: PlayerId | null;
      /** Ad-hoc line: replaces all skaters (D20). */
      players?: { forwards: PlayerId[]; defense: PlayerId[] };
    }
  | { type: "STRENGTH"; strength: Strength }
  | { type: "GOAL_FOR"; scorer: PlayerRef; assists: PlayerRef[]; strength?: Strength }
  | { type: "GOAL_AGAINST"; oppNumber?: number; strength?: Strength }
  | { type: "PENALTY_US"; player: PlayerRef; infraction: string; minutes: number }
  | { type: "PENALTY_THEM"; oppNumber: number; infraction: string; minutes: number }
  | { type: "NOTE"; text: string }
  | { type: "OPP_NOTE"; text: string }
  | { type: "PERIOD_START"; period: Period }
  | { type: "PERIOD_END"; period: Period }
  | { type: "SHOOTOUT"; result: "won" | "lost" }
  | { type: "GAME_END" }
  /** Input still waiting for an answer; answering fills in this same row (D11). */
  | { type: "UNRESOLVED"; rawText: string; question: string; candidates: EventPayload[] };

export type EventType = EventPayload["type"];

/** One row in a game's ordered event list. Corrections edit the row in place (D11). */
export interface GameEvent {
  id: number;
  gameId: string;
  /** Position in the game; never changes once assigned. */
  seq: number;
  period: Period;
  /** Time of day the event was logged (ms since epoch). */
  wallTime: number;
  /** Events created by the same Log tap share a tapId (one undo card, D8). */
  tapId: string;
  deleted: boolean;
  payload: EventPayload;
}

export interface PlayerLine {
  goals: number;
  assists: number;
  points: number;
  pim: number;
  plusMinus: number;
  /** Rough on-ice time (ms), wall clock, paused between periods. */
  iceTimeMs: number;
}

export type Suggestion =
  | { kind: "GO_PK"; units: string[] }
  | { kind: "GO_PP"; units: string[] }
  | { kind: "BACK_TO_EVEN" };

export interface OnIce {
  forwards: PlayerId[];
  defense: PlayerId[];
  goalie: PlayerId | null;
  strength: Strength;
}

export interface GameState {
  status: "pregame" | "live" | "final";
  period: Period | null;
  intermission: boolean;
  onIce: OnIce;
  lineup: Lineup | null;
  /** Goals only. */
  score: { us: number; them: number };
  /** Goals plus 1 for the shootout winner (D6). */
  finalScore: { us: number; them: number };
  shootout: "won" | "lost" | null;
  pim: { us: number; them: number };
  players: Record<PlayerId, PlayerLine>;
  /** Spoken numbers not yet matched to a roster player, with the events that use them. */
  unknownNumbers: { number: number; eventIds: number[] }[];
  needsReview: GameEvent[];
  notes: GameEvent[];
  oppNotes: GameEvent[];
  suggestion: { forEventId: number; value: Suggestion } | null;
  /** When the current forwards / defense went on, and paused time since then. */
  shift: { forwards: ShiftClock; defense: ShiftClock };
}

export interface ShiftClock {
  startedAt: number | null;
  pausedMs: number;
  pausedAt: number | null;
}
