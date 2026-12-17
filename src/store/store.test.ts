import { afterEach, describe, expect, test } from "bun:test";
import Dexie from "dexie";
import { replay } from "../engine/replay";
import type { Lineup } from "../engine/types";
import { BenchDB, Store } from "./db";

const lineup: Lineup = {
  lines: [{ name: "L1", forwards: ["f1", "f2", "f3"] }],
  dPairs: [{ name: "D1", defense: ["d1", "d2"] }],
  goalie: "g1",
  pp: [],
  pk: [],
};

let open: BenchDB[] = [];
let n = 0;
function freshStore(now = () => 1_000) {
  const db = new BenchDB(`test-${++n}`);
  open.push(db);
  return new Store(db, now);
}

afterEach(async () => {
  for (const db of open) await db.delete();
  open = [];
});

describe("appending events", () => {
  test("rows get increasing seq, the tap id, and the current period", async () => {
    const store = freshStore();
    await store.startGame("g", lineup);
    await store.appendEvents("g", [{ type: "PERIOD_END", period: 1 }, { type: "PERIOD_START", period: 2 }]);
    const [goal] = await store.appendEvents("g", [{ type: "GOAL_AGAINST" }], "tap-9");
    expect(goal).toMatchObject({ seq: 5, period: 2, tapId: "tap-9", deleted: false });
    expect((await store.listEvents("g")).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  test("a period start is stamped with the period it starts", async () => {
    const store = freshStore();
    await store.startGame("g", lineup);
    await store.appendEvents("g", [{ type: "PERIOD_END", period: 1 }]);
    const [start2] = await store.appendEvents("g", [{ type: "PERIOD_START", period: 2 }]);
    expect((await store.listEvents("g")).map((e) => e.period)).toEqual([1, 1, 1, 2]);
    expect(start2!.period).toBe(2);
  });

  test("events from one Log tap are written all or nothing (D7)", async () => {
    const store = freshStore();
    let seen = 0;
    store.db.events.hook("creating", () => {
      if (++seen === 2) throw new Error("disk full");
    });
    await expect(
      store.appendEvents("g", [{ type: "NOTE", text: "one" }, { type: "NOTE", text: "two" }]),
    ).rejects.toThrow();
    expect(await store.listEvents("g")).toHaveLength(0);
  });

  test("events of other games are untouched and ordered separately", async () => {
    const store = freshStore();
    await store.appendEvents("a", [{ type: "NOTE", text: "a1" }]);
    await store.appendEvents("b", [{ type: "NOTE", text: "b1" }]);
    await store.appendEvents("a", [{ type: "NOTE", text: "a2" }]);
    expect((await store.listEvents("a")).map((e) => e.seq)).toEqual([1, 2]);
    expect((await store.listEvents("b")).map((e) => e.seq)).toEqual([1]);
  });
});

describe("corrections in place (D11)", () => {
  test("edit, delete and restore keep the row's seq", async () => {
    const store = freshStore();
    const [goal] = await store.appendEvents("g", [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]);
    await store.editEvent(goal!.id, { type: "GOAL_FOR", scorer: { playerId: "f2" }, assists: [] });
    await store.setDeleted(goal!.id, true);
    expect(replay(await store.listEvents("g")).score.us).toBe(0);
    await store.setDeleted(goal!.id, false);
    const [row] = await store.listEvents("g");
    expect(row).toMatchObject({ seq: 1, deleted: false });
    expect(replay([row!]).players.f2!.goals).toBe(1);
  });

  test("✕ on an undo card deletes every event from that tap (D8)", async () => {
    const store = freshStore();
    await store.appendEvents("g", [{ type: "NOTE", text: "keep" }], "tap-1");
    await store.appendEvents("g", [{ type: "NOTE", text: "x" }, { type: "NOTE", text: "y" }], "tap-2");
    await store.setTapDeleted("tap-2", true);
    expect((await store.listEvents("g")).map((e) => e.deleted)).toEqual([false, true, true]);
  });
});

describe("voice fix-ups", () => {
  test("'It's a note' swaps a tap's events for the note in one go", async () => {
    const store = freshStore();
    await store.appendEvents("g", [{ type: "GOAL_AGAINST", oppNumber: 22 }], "tap-1");
    await store.replaceTap("g", "tap-1", [{ type: "OPP_NOTE", text: "Their 22 scored" }]);
    const state = replay(await store.listEvents("g"));
    expect(state.score.them).toBe(0);
    expect(state.oppNotes.map((e) => e.payload)).toEqual([{ type: "OPP_NOTE", text: "Their 22 scored" }]);
  });

  test("#23? can be pointed at a roster player, in this game only", async () => {
    const store = freshStore();
    const goal23 = { type: "GOAL_FOR" as const, scorer: { unknownNumber: 23 }, assists: [{ unknownNumber: 23 }] };
    await store.appendEvents("g", [goal23, { type: "PENALTY_US", player: { unknownNumber: 23 }, infraction: "hooking", minutes: 2 }]);
    await store.appendEvents("other", [goal23]);
    await store.resolveUnknownNumber("g", 23, "p32");
    const state = replay(await store.listEvents("g"));
    expect(state.unknownNumbers).toEqual([]);
    expect(state.players.p32).toMatchObject({ goals: 1, assists: 1, pim: 2 });
    expect(replay(await store.listEvents("other")).unknownNumbers).toHaveLength(1);
  });

  test("#23? can add a new player to the roster and credit them", async () => {
    const store = freshStore();
    await store.appendEvents("g", [{ type: "GOAL_FOR", scorer: { unknownNumber: 23 }, assists: [] }]);
    await store.resolveUnknownNumber("g", 23, { name: "Call-up", position: "F" });
    const [player] = await store.listPlayers();
    expect(player).toMatchObject({ number: 23, name: "Call-up", active: true });
    expect(replay(await store.listEvents("g")).players[player!.playerId]!.goals).toBe(1);
  });
});

describe("deleting a game", () => {
  test("removes that game and its events, and leaves other games alone", async () => {
    const store = freshStore();
    const test1 = await store.createGame("2026-12-16", "opp");
    const real = await store.createGame("2026-12-20", "opp");
    await store.startGame(test1.gameId, lineup);
    await store.startGame(real.gameId, lineup);
    await store.deleteGame(test1.gameId);
    expect((await store.listGames()).map((g) => g.gameId)).toEqual([real.gameId]);
    expect(await store.listEvents(test1.gameId)).toHaveLength(0);
    expect(await store.listEvents(real.gameId)).toHaveLength(2);
  });
});

describe("finishing a game (D19)", () => {
  test("Final ends the game and makes its last lineup the next starting lines", async () => {
    const store = freshStore();
    await store.startGame("g", lineup);
    const changed: Lineup = { ...lineup, lines: [{ name: "L1", forwards: ["f1", "f2", "f7"] }] };
    await store.appendEvents("g", [{ type: "LINEUP_SET", lineup: changed }]);
    await store.finishGame("g");
    expect(replay(await store.listEvents("g")).status).toBe("final");
    expect(await store.getLineTemplate()).toEqual(changed);
  });
});

describe("saved data survives app updates", () => {
  // Frozen copy of the version-1 schema. When version 2 ships, keep this and add
  // a v2 copy; each must open with the current BenchDB and replay identically.
  test("a database written with schema v1 opens with the current code", async () => {
    const name = `test-v1-${++n}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
      players: "playerId, number",
      opponents: "opponentId, name, *aliases",
      games: "gameId, opponentId, date",
      lineTemplate: "key",
      events: "++id, [gameId+seq], gameId, tapId",
    });
    await v1.table("events").bulkAdd([
      { gameId: "g", seq: 1, period: 1, wallTime: 0, tapId: "t1", deleted: false, payload: { type: "LINEUP_SET", lineup } },
      { gameId: "g", seq: 2, period: 1, wallTime: 0, tapId: "t2", deleted: false, payload: { type: "PERIOD_START", period: 1 } },
      { gameId: "g", seq: 3, period: 1, wallTime: 0, tapId: "t3", deleted: false, payload: { type: "LINE_CHANGE", forwardUnit: "L1", defenseUnit: "D1" } },
      { gameId: "g", seq: 4, period: 1, wallTime: 0, tapId: "t4", deleted: false, payload: { type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] } },
    ]);
    const before = replay(await v1.table("events").toArray());
    v1.close();

    const db = new BenchDB(name);
    open.push(db);
    const after = replay(await new Store(db).listEvents("g"));
    expect(after).toEqual(before);
    expect(after.score.us).toBe(1);
  });
});
