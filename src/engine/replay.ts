import type {
  GameEvent,
  GameState,
  PlayerId,
  PlayerLine,
  PlayerRef,
  ShiftClock,
  Strength,
} from "./types";

// Every stat comes from replaying the game's ordered event list (D1, D11).
// Deleted rows are skipped; edited rows are replayed as they now read.
//
// On-ice state machine:
//   LINEUP_SET            → unit definitions (+ starting goalie, once)
//   LINE_CHANGE L*/D*     → replaces that half only; strength unchanged
//   LINE_CHANGE PP*/PK*   → replaces both halves, strength = PP/PK
//   LINE_CHANGE players   → ad-hoc, replaces both halves; strength unchanged
//   STRENGTH              → strength only
//   PERIOD_END … START    → shift clocks paused (intermission)

export function replay(events: GameEvent[]): GameState {
  const state = emptyState();
  let goalieSet = false;
  const unknown = new Map<number, number[]>();

  const ordered = events.filter((e) => !e.deleted).sort((a, b) => a.seq - b.seq);

  for (const e of ordered) {
    const p = e.payload;
    const t = e.wallTime;

    switch (p.type) {
      case "LINEUP_SET":
        state.lineup = p.lineup;
        if (!goalieSet) {
          state.onIce.goalie = p.lineup.goalie;
          goalieSet = true;
        }
        break;

      case "LINE_CHANGE": {
        const lineup = state.lineup;
        if (p.specialUnit && lineup) {
          const pp = lineup.pp.find((u) => u.name === p.specialUnit);
          const pk = lineup.pk.find((u) => u.name === p.specialUnit);
          const unit = pp ?? pk;
          if (unit) {
            setForwards(state, unit.forwards, t);
            setDefense(state, unit.defense, t);
            state.onIce.strength = pp ? "PP" : "PK";
            if (state.suggestion && state.suggestion.value.kind !== "BACK_TO_EVEN") state.suggestion = null;
          }
        } else if (p.players) {
          setForwards(state, p.players.forwards, t);
          setDefense(state, p.players.defense, t);
        } else if (lineup) {
          const line = p.forwardUnit ? lineup.lines.find((l) => l.name === p.forwardUnit) : undefined;
          const pair = p.defenseUnit ? lineup.dPairs.find((d) => d.name === p.defenseUnit) : undefined;
          if (line) setForwards(state, line.forwards, t);
          if (pair) setDefense(state, pair.defense, t);
        }
        if (p.goalie !== undefined) {
          state.onIce.goalie = p.goalie;
          goalieSet = true;
        }
        break;
      }

      case "STRENGTH":
        state.onIce.strength = p.strength;
        if (state.suggestion?.value.kind === "BACK_TO_EVEN") state.suggestion = null;
        break;

      case "GOAL_FOR": {
        state.score.us++;
        credit(state, unknown, e.id, p.scorer, (l) => l.goals++);
        for (const a of p.assists) credit(state, unknown, e.id, a, (l) => l.assists++);
        const strength = p.strength ?? state.onIce.strength;
        // Power-play goals for don't count toward plus/minus.
        if (strength !== "PP") skaters(state).forEach((id) => line(state, id).plusMinus++);
        if (state.onIce.strength === "PP") state.suggestion = { forEventId: e.id, value: { kind: "BACK_TO_EVEN" } };
        break;
      }

      case "GOAL_AGAINST": {
        state.score.them++;
        const strength = p.strength ?? state.onIce.strength;
        // Goals against while short-handed don't count toward plus/minus.
        if (strength !== "PK") skaters(state).forEach((id) => line(state, id).plusMinus--);
        if (state.onIce.strength === "PK") state.suggestion = { forEventId: e.id, value: { kind: "BACK_TO_EVEN" } };
        break;
      }

      case "PENALTY_US":
        state.pim.us += p.minutes;
        credit(state, unknown, e.id, p.player, (l) => (l.pim += p.minutes));
        state.suggestion = {
          forEventId: e.id,
          value: { kind: "GO_PK", units: state.lineup?.pk.map((u) => u.name) ?? [] },
        };
        break;

      case "PENALTY_THEM":
        state.pim.them += p.minutes;
        state.suggestion = {
          forEventId: e.id,
          value: { kind: "GO_PP", units: state.lineup?.pp.map((u) => u.name) ?? [] },
        };
        break;

      case "NOTE":
        state.notes.push(e);
        break;

      case "OPP_NOTE":
        state.oppNotes.push(e);
        break;

      case "PERIOD_START":
        state.status = "live";
        state.period = p.period;
        state.intermission = false;
        resume(state.shift.forwards, t);
        resume(state.shift.defense, t);
        break;

      case "PERIOD_END":
        state.intermission = true;
        pause(state.shift.forwards, t);
        pause(state.shift.defense, t);
        break;

      case "SHOOTOUT":
        state.shootout = p.result;
        break;

      case "GAME_END":
        // Credit the shifts that were on when the game ended.
        setForwards(state, [], t);
        setDefense(state, [], t);
        state.status = "final";
        state.intermission = false;
        state.suggestion = null;
        break;

      case "UNRESOLVED":
        state.needsReview.push(e);
        break;
    }
  }

  state.finalScore = {
    us: state.score.us + (state.shootout === "won" ? 1 : 0),
    them: state.score.them + (state.shootout === "lost" ? 1 : 0),
  };
  state.unknownNumbers = [...unknown].map(([number, eventIds]) => ({ number, eventIds }));
  return state;
}

/** Milliseconds the current shift has been on the ice at `now`, excluding intermissions. */
export function shiftElapsed(clock: ShiftClock, now: number): number {
  if (clock.startedAt === null) return 0;
  return (clock.pausedAt ?? now) - clock.startedAt - clock.pausedMs;
}

function emptyState(): GameState {
  return {
    status: "pregame",
    period: null,
    intermission: false,
    onIce: { forwards: [], defense: [], goalie: null, strength: "EV" as Strength },
    lineup: null,
    score: { us: 0, them: 0 },
    finalScore: { us: 0, them: 0 },
    shootout: null,
    pim: { us: 0, them: 0 },
    players: {},
    unknownNumbers: [],
    needsReview: [],
    notes: [],
    oppNotes: [],
    suggestion: null,
    shift: { forwards: newClock(), defense: newClock() },
  };
}

function newClock(): ShiftClock {
  return { startedAt: null, pausedMs: 0, pausedAt: null };
}

function line(state: GameState, id: PlayerId): PlayerLine {
  return (state.players[id] ??= { goals: 0, assists: 0, points: 0, pim: 0, plusMinus: 0, iceTimeMs: 0 });
}

function credit(
  state: GameState,
  unknown: Map<number, number[]>,
  eventId: number,
  ref: PlayerRef,
  apply: (l: PlayerLine) => void,
) {
  if ("playerId" in ref) {
    const l = line(state, ref.playerId);
    apply(l);
    l.points = l.goals + l.assists;
  } else {
    const ids = unknown.get(ref.unknownNumber) ?? [];
    if (!ids.includes(eventId)) ids.push(eventId);
    unknown.set(ref.unknownNumber, ids);
  }
}

function skaters(state: GameState): PlayerId[] {
  return [...state.onIce.forwards, ...state.onIce.defense];
}

function setForwards(state: GameState, ids: PlayerId[], t: number) {
  endShift(state, state.onIce.forwards, state.shift.forwards, t);
  state.onIce.forwards = [...ids];
  startShift(state, state.shift.forwards, t);
}

function setDefense(state: GameState, ids: PlayerId[], t: number) {
  endShift(state, state.onIce.defense, state.shift.defense, t);
  state.onIce.defense = [...ids];
  startShift(state, state.shift.defense, t);
}

function endShift(state: GameState, ids: PlayerId[], clock: ShiftClock, t: number) {
  const ms = shiftElapsed(clock, t);
  for (const id of ids) line(state, id).iceTimeMs += ms;
}

function startShift(state: GameState, clock: ShiftClock, t: number) {
  clock.startedAt = t;
  clock.pausedMs = 0;
  clock.pausedAt = state.intermission ? t : null;
}

function pause(clock: ShiftClock, t: number) {
  if (clock.startedAt !== null && clock.pausedAt === null) clock.pausedAt = t;
}

function resume(clock: ShiftClock, t: number) {
  if (clock.pausedAt !== null) {
    clock.pausedMs += t - clock.pausedAt;
    clock.pausedAt = null;
  }
}
