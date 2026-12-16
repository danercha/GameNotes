import { describe, expect, test } from "bun:test";
import { replay, shiftElapsed } from "./replay";
import type { EventPayload, GameEvent, Lineup, Period } from "./types";

const lineup: Lineup = {
  lines: [
    { name: "L1", forwards: ["f1", "f2", "f3"] },
    { name: "L2", forwards: ["f4", "f5", "f6"] },
  ],
  dPairs: [
    { name: "D1", defense: ["d1", "d2"] },
    { name: "D2", defense: ["d3", "d4"] },
  ],
  goalie: "g1",
  pp: [{ name: "PP1", forwards: ["f1", "f2", "f4"], defense: ["d1", "d3"] }],
  pk: [{ name: "PK1", forwards: ["f5", "f6"], defense: ["d2", "d4"] }],
};

/** Builds an ordered event list; `at` is minutes after the opening face-off. */
function game(...rows: [EventPayload, { at?: number; period?: Period; deleted?: boolean }?][]): GameEvent[] {
  return rows.map(([payload, o = {}], i) => ({
    id: i + 1,
    gameId: "g",
    seq: i + 1,
    period: o.period ?? 1,
    wallTime: (o.at ?? i) * 60_000,
    tapId: `t${i + 1}`,
    deleted: o.deleted ?? false,
    payload,
  }));
}

const start = (): [EventPayload, { at: number }][] => [
  [{ type: "LINEUP_SET", lineup }, { at: 0 }],
  [{ type: "PERIOD_START", period: 1 }, { at: 0 }],
  [{ type: "LINE_CHANGE", forwardUnit: "L1", defenseUnit: "D1" }, { at: 0 }],
];

describe("score and points", () => {
  test("goal for credits scorer, assists and the score", () => {
    const s = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [{ playerId: "f2" }, { playerId: "d1" }] }]));
    expect(s.score).toEqual({ us: 1, them: 0 });
    expect(s.players.f1).toMatchObject({ goals: 1, points: 1 });
    expect(s.players.f2).toMatchObject({ assists: 1, points: 1 });
    expect(s.players.d1).toMatchObject({ assists: 1, points: 1 });
  });

  test("penalty minutes add up per side and per player", () => {
    const s = replay(
      game(
        ...start(),
        [{ type: "PENALTY_US", player: { playerId: "f3" }, infraction: "tripping", minutes: 2 }],
        [{ type: "PENALTY_THEM", oppNumber: 8, infraction: "hooking", minutes: 5 }],
      ),
    );
    expect(s.pim).toEqual({ us: 2, them: 5 });
    expect(s.players.f3!.pim).toBe(2);
  });
});

describe("plus/minus", () => {
  test("even-strength goals credit every skater on the ice, not the goalie", () => {
    const s = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }], [{ type: "GOAL_AGAINST" }]));
    for (const id of ["f1", "f2", "f3", "d1", "d2"]) expect(s.players[id]!.plusMinus).toBe(0);
    const one = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]));
    for (const id of ["f1", "f2", "f3", "d1", "d2"]) expect(one.players[id]!.plusMinus).toBe(1);
    expect(one.players.g1).toBeUndefined();
  });

  test("power-play goal for does not count", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PP1" }], [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]));
    expect(s.players.f1!.plusMinus).toBe(0);
    expect(s.players.f1!.goals).toBe(1);
  });

  test("goal against while short-handed does not count", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PK1" }], [{ type: "GOAL_AGAINST" }]));
    for (const id of ["f5", "f6", "d2", "d4"]) expect(s.players[id]?.plusMinus ?? 0).toBe(0);
  });

  test("short-handed goal for counts", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PK1" }], [{ type: "GOAL_FOR", scorer: { playerId: "f5" }, assists: [] }]));
    for (const id of ["f5", "f6", "d2", "d4"]) expect(s.players[id]!.plusMinus).toBe(1);
  });

  test("a spoken strength override wins over the on-ice strength", () => {
    const s = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [], strength: "PP" }]));
    expect(s.players.f1!.plusMinus).toBe(0);
  });
});

describe("on-ice and strength", () => {
  test("forward and D chips change only their half", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", defenseUnit: "D2" }]));
    expect(s.onIce.forwards).toEqual(["f1", "f2", "f3"]);
    expect(s.onIce.defense).toEqual(["d3", "d4"]);
  });

  test("a special unit fills both halves and sets strength (D18)", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PK1" }]));
    expect(s.onIce).toMatchObject({ forwards: ["f5", "f6"], defense: ["d2", "d4"], strength: "PK" });
  });

  test("changing only the D during a penalty kill keeps strength PK", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PK1" }], [{ type: "LINE_CHANGE", defenseUnit: "D1" }]));
    expect(s.onIce.strength).toBe("PK");
    expect(s.onIce.forwards).toEqual(["f5", "f6"]);
    expect(s.onIce.defense).toEqual(["d1", "d2"]);
  });

  test("an ad-hoc line replaces all skaters (D20)", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", players: { forwards: ["f1", "f4", "f5"], defense: ["f2", "d1"] } }]));
    expect(s.onIce.forwards).toEqual(["f1", "f4", "f5"]);
    expect(s.onIce.defense).toEqual(["f2", "d1"]);
    const g = replay(game(...start(), [{ type: "LINE_CHANGE", players: { forwards: ["f1", "f4", "f5"], defense: ["f2", "d1"] } }], [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]));
    expect(Object.entries(g.players).filter(([, l]) => l.plusMinus === 1).map(([id]) => id).sort()).toEqual(["d1", "f1", "f2", "f4", "f5"]);
  });

  test("empty net and goalie back", () => {
    const pulled = replay(game(...start(), [{ type: "LINE_CHANGE", goalie: null }]));
    expect(pulled.onIce.goalie).toBeNull();
    const back = replay(game(...start(), [{ type: "LINE_CHANGE", goalie: null }], [{ type: "LINE_CHANGE", goalie: "g1" }]));
    expect(back.onIce.goalie).toBe("g1");
  });

  test("a mid-game LINEUP_SET changes units, not who is on the ice", () => {
    const changed: Lineup = { ...lineup, lines: [{ name: "L1", forwards: ["f1", "f2", "f7"] }, lineup.lines[1]!] };
    const s = replay(game(...start(), [{ type: "LINEUP_SET", lineup: changed }]));
    expect(s.onIce.forwards).toEqual(["f1", "f2", "f3"]);
    const next = replay(game(...start(), [{ type: "LINEUP_SET", lineup: changed }], [{ type: "LINE_CHANGE", forwardUnit: "L1" }]));
    expect(next.onIce.forwards).toEqual(["f1", "f2", "f7"]);
  });
});

describe("suggestions", () => {
  test("our penalty suggests the PK units; taking one clears it", () => {
    const s = replay(game(...start(), [{ type: "PENALTY_US", player: { playerId: "f3" }, infraction: "tripping", minutes: 2 }]));
    expect(s.suggestion?.value).toEqual({ kind: "GO_PK", units: ["PK1"] });
    const taken = replay(game(...start(), [{ type: "PENALTY_US", player: { playerId: "f3" }, infraction: "tripping", minutes: 2 }], [{ type: "LINE_CHANGE", specialUnit: "PK1" }]));
    expect(taken.suggestion).toBeNull();
  });

  test("their penalty suggests the PP units", () => {
    const s = replay(game(...start(), [{ type: "PENALTY_THEM", oppNumber: 8, infraction: "hooking", minutes: 2 }]));
    expect(s.suggestion?.value).toEqual({ kind: "GO_PP", units: ["PP1"] });
  });

  test("a PP goal for suggests back to even; STRENGTH EV clears it", () => {
    const s = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PP1" }], [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]));
    expect(s.suggestion?.value).toEqual({ kind: "BACK_TO_EVEN" });
    const even = replay(game(...start(), [{ type: "LINE_CHANGE", specialUnit: "PP1" }], [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }], [{ type: "STRENGTH", strength: "EV" }]));
    expect(even.suggestion).toBeNull();
    expect(even.onIce.strength).toBe("EV");
  });
});

describe("corrections edit in place (D11)", () => {
  test("a deleted goal no longer counts anywhere", () => {
    const s = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [{ playerId: "f2" }] }, { deleted: true }]));
    expect(s.score.us).toBe(0);
    expect(s.players.f1?.goals ?? 0).toBe(0);
    expect(s.players.f2?.plusMinus ?? 0).toBe(0);
  });

  test("deleting a wrong line change fixes plus/minus of later goals", () => {
    const wrong = game(...start(), [{ type: "LINE_CHANGE", forwardUnit: "L2" }], [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]);
    expect(replay(wrong).players.f4!.plusMinus).toBe(1);
    wrong[3]!.deleted = true;
    const fixed = replay(wrong);
    expect(fixed.players.f4?.plusMinus ?? 0).toBe(0);
    expect(fixed.players.f1!.plusMinus).toBe(1);
  });

  test("an UNRESOLVED row filled in later counts at its original position", () => {
    const rows = game(
      ...start(),
      [{ type: "UNRESOLVED", rawText: "goal 17", question: "Ours or theirs?", candidates: [] }],
      [{ type: "LINE_CHANGE", forwardUnit: "L2", defenseUnit: "D2" }],
    );
    expect(replay(rows).needsReview).toHaveLength(1);
    rows[3]!.payload = { type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] };
    const s = replay(rows);
    expect(s.needsReview).toHaveLength(0);
    expect(s.players.f1!.plusMinus).toBe(1);
    expect(s.players.f4?.plusMinus ?? 0).toBe(0);
  });

  test("deleting an UNRESOLVED row dismisses it", () => {
    const s = replay(game(...start(), [{ type: "UNRESOLVED", rawText: "penalty 8", question: "Us or them?", candidates: [] }, { deleted: true }]));
    expect(s.needsReview).toHaveLength(0);
  });
});

describe("unknown jersey numbers", () => {
  test("still count on the scoreboard and are listed for fixing", () => {
    const s = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { unknownNumber: 23 }, assists: [{ playerId: "f2" }] }]));
    expect(s.score.us).toBe(1);
    expect(s.players.f1!.plusMinus).toBe(1);
    expect(s.unknownNumbers).toEqual([{ number: 23, eventIds: [4] }]);
  });
});

describe("periods, overtime and shootout (D6)", () => {
  test("periods move the game from pregame to live to final", () => {
    expect(replay(game([{ type: "LINEUP_SET", lineup }])).status).toBe("pregame");
    const live = replay(game(...start(), [{ type: "PERIOD_END", period: 1 }], [{ type: "PERIOD_START", period: 2 }]));
    expect(live).toMatchObject({ status: "live", period: 2, intermission: false });
    const ot = replay(game(...start(), [{ type: "PERIOD_END", period: 3 }], [{ type: "PERIOD_START", period: "OT" }]));
    expect(ot.period).toBe("OT");
    expect(replay(game(...start(), [{ type: "GAME_END" }])).status).toBe("final");
  });

  test("a shootout win adds one to our final score only", () => {
    const s = replay(game(...start(), [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }], [{ type: "GOAL_AGAINST" }], [{ type: "SHOOTOUT", result: "won" }], [{ type: "GAME_END" }]));
    expect(s.score).toEqual({ us: 1, them: 1 });
    expect(s.finalScore).toEqual({ us: 2, them: 1 });
  });
});

describe("shift clocks and ice time", () => {
  test("the shift timer pauses between periods", () => {
    const s = replay(game(...start(), [{ type: "PERIOD_END", period: 1 }, { at: 20 }], [{ type: "PERIOD_START", period: 2 }, { at: 35 }]));
    expect(shiftElapsed(s.shift.forwards, 36 * 60_000)).toBe(21 * 60_000);
  });

  test("ice time is credited when a half changes, excluding the intermission", () => {
    const s = replay(
      game(
        ...start(),
        [{ type: "LINE_CHANGE", forwardUnit: "L2" }, { at: 1 }],
        [{ type: "PERIOD_END", period: 1 }, { at: 20 }],
        [{ type: "PERIOD_START", period: 2 }, { at: 35 }],
        [{ type: "LINE_CHANGE", forwardUnit: "L1" }, { at: 36 }],
      ),
    );
    expect(s.players.f1!.iceTimeMs).toBe(1 * 60_000);
    expect(s.players.f4!.iceTimeMs).toBe(20 * 60_000);
  });
});

describe("notes", () => {
  test("notes and opponent notes are kept apart", () => {
    const s = replay(game(...start(), [{ type: "NOTE", text: "change faster" }], [{ type: "OPP_NOTE", text: "their 22 cuts middle" }]));
    expect(s.notes.map((e) => e.payload)).toEqual([{ type: "NOTE", text: "change faster" }]);
    expect(s.oppNotes.map((e) => e.payload)).toEqual([{ type: "OPP_NOTE", text: "their 22 cuts middle" }]);
  });
});
