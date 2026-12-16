import { describe as group, expect, test } from "bun:test";
import { replay } from "../engine/replay";
import type { EventPayload, GameEvent } from "../engine/types";
import { describe, emptyLineup, parseRoster, periodActions } from "./logic";

group("parseRoster", () => {
  test("reads number, name and position in common pasted formats", () => {
    const { players, skipped } = parseRoster("17 Smith F\n4, Park, D\n#31 Lee G\n9 Mary Jo Lee\n\nCoach Bob");
    expect(players).toEqual([
      { number: 17, name: "Smith", position: "F" },
      { number: 4, name: "Park", position: "D" },
      { number: 31, name: "Lee", position: "G" },
      { number: 9, name: "Mary Jo Lee", position: "F" },
    ]);
    expect(skipped).toEqual(["Coach Bob"]);
  });
});

function events(...payloads: EventPayload[]): GameEvent[] {
  return payloads.map((payload, i) => ({ id: i + 1, gameId: "g", seq: i + 1, period: 1, wallTime: i, tapId: `t${i}`, deleted: false, payload }));
}
const labels = (...p: EventPayload[]) => periodActions(replay(events({ type: "LINEUP_SET", lineup: emptyLineup() }, ...p))).map((a) => a.label);

group("periodActions (D6)", () => {
  test("pregame offers nothing; a live period offers its end", () => {
    expect(labels()).toEqual([]);
    expect(labels({ type: "PERIOD_START", period: 1 })).toEqual(["End P1"]);
  });

  test("after P1 or P2 the next period starts", () => {
    expect(labels({ type: "PERIOD_START", period: 1 }, { type: "PERIOD_END", period: 1 })).toEqual(["Start P2"]);
  });

  test("after P3: overtime, shootout or final", () => {
    expect(labels({ type: "PERIOD_START", period: 3 }, { type: "PERIOD_END", period: 3 })).toEqual(["Start OT", "Shootout won", "Shootout lost", "Final"]);
  });

  test("after OT: shootout or final; after a shootout: final only", () => {
    expect(labels({ type: "PERIOD_START", period: "OT" }, { type: "PERIOD_END", period: "OT" })).toEqual(["Shootout won", "Shootout lost", "Final"]);
    expect(labels({ type: "PERIOD_START", period: "OT" }, { type: "PERIOD_END", period: "OT" }, { type: "SHOOTOUT", result: "won" })).toEqual(["Final"]);
  });

  test("a finished game offers nothing", () => {
    expect(labels({ type: "PERIOD_START", period: 3 }, { type: "GAME_END" })).toEqual([]);
  });
});

group("describe", () => {
  const num = (id: string) => ({ a: "#17", b: "#9", c: "#4" })[id] ?? "?";
  test("goals, penalties and unknown numbers read naturally", () => {
    expect(describe({ type: "GOAL_FOR", scorer: { playerId: "a" }, assists: [{ playerId: "b" }, { playerId: "c" }] }, num)).toBe("Goal us #17 (#9, #4)");
    expect(describe({ type: "GOAL_FOR", scorer: { unknownNumber: 23 }, assists: [] }, num)).toBe("Goal us #23?");
    expect(describe({ type: "PENALTY_THEM", oppNumber: 8, infraction: "hooking", minutes: 2 }, num)).toBe("Penalty them #8 hooking 2'");
  });
});
