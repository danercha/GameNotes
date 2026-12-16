import { afterEach, describe, expect, test } from "bun:test";
import { replay } from "../engine/replay";
import type { Lineup } from "../engine/types";
import { exportAll, InvalidBackupError, parseBackup, restoreAll, summarize } from "./backup";
import { BenchDB, ReadOnlyError, Store } from "./db";
import { shouldRemindBackup } from "./reminder";

const lineup: Lineup = {
  lines: [{ name: "L1", forwards: ["f1", "f2", "f3"] }],
  dPairs: [{ name: "D1", defense: ["d1", "d2"] }],
  goalie: "g1",
  pp: [],
  pk: [],
};

let open: BenchDB[] = [];
let n = 0;
function freshStore(canWrite = () => true) {
  const db = new BenchDB(`backup-test-${++n}`);
  open.push(db);
  return new Store(db, () => 5_000, canWrite);
}
afterEach(async () => {
  for (const db of open) await db.delete();
  open = [];
});

async function seasonOn(store: Store, date: string) {
  await store.upsertPlayers([{ number: 17, name: "Smith", position: "F" }]);
  const opp = await store.findOrCreateOpponent("Northside Hawks");
  const game = await store.createGame(date, opp.opponentId);
  await store.startGame(game.gameId, lineup);
  await store.appendEvents(game.gameId, [{ type: "LINE_CHANGE", forwardUnit: "L1", defenseUnit: "D1" }]);
  await store.appendEvents(game.gameId, [{ type: "GOAL_FOR", scorer: { playerId: "f1" }, assists: [] }]);
  await store.finishGame(game.gameId);
  return game.gameId;
}

describe("backup and restore (D2, D21)", () => {
  test("export → restore on a fresh phone reproduces every game exactly", async () => {
    const phone = freshStore();
    const gameId = await seasonOn(phone, "2026-12-08");
    const file = JSON.stringify(await exportAll(phone));

    const newPhone = freshStore();
    await restoreAll(newPhone, parseBackup(file));
    expect(replay(await newPhone.listEvents(gameId))).toEqual(replay(await phone.listEvents(gameId)));
    expect(await newPhone.listPlayers()).toEqual(await phone.listPlayers());
    expect(await newPhone.getLineTemplate()).toEqual(lineup);
  });

  test("damaged or foreign files are rejected before anything is written", () => {
    expect(() => parseBackup("not json")).toThrow(InvalidBackupError);
    expect(() => parseBackup(JSON.stringify({ app: "other" }))).toThrow(InvalidBackupError);
    expect(() => parseBackup(JSON.stringify({ app: "bench", version: 99 }))).toThrow(/version 99/);
    expect(() => parseBackup(JSON.stringify({ app: "bench", version: 1, players: [], opponents: [], games: [], events: [{ seq: 1 }] }))).toThrow(/damaged/);
  });

  test("restore keeps a safety copy of what the phone had before", async () => {
    const phone = freshStore();
    await seasonOn(phone, "2026-12-15");
    const before = await exportAll(phone, 1);
    const older = freshStore();
    await seasonOn(older, "2026-12-08");

    const safety = await restoreAll(phone, await exportAll(older), 1);
    expect(safety).toEqual(before);
    expect(JSON.parse(String(await phone.getMeta("preRestoreSnapshot")))).toEqual(before);
    expect(summarize(await exportAll(phone)).latestGameDate).toBe("2026-12-08");
  });

  test("a restore that fails part-way leaves the phone unchanged", async () => {
    const phone = freshStore();
    await seasonOn(phone, "2026-12-15");
    const before = await exportAll(phone, 1);
    const older = freshStore();
    await seasonOn(older, "2026-12-08");
    const backup = await exportAll(older);

    phone.db.events.hook("creating", () => {
      throw new Error("disk full");
    });
    await expect(restoreAll(phone, backup)).rejects.toThrow();
    expect(await exportAll(phone, 1)).toEqual(before);
  });

  test("summary compares games, players and the latest game date", () => {
    expect(summarize({ games: [{ gameId: "a", date: "2026-12-01", opponentId: "x" }, { gameId: "b", date: "2026-12-08", opponentId: "x" }], players: [] })).toEqual({
      games: 2,
      players: 0,
      latestGameDate: "2026-12-08",
    });
  });
});

describe("install gate (D4)", () => {
  test("every write is refused outside the installed app", async () => {
    const store = freshStore(() => false);
    const writes: (() => Promise<unknown>)[] = [
      () => store.appendEvents("g", [{ type: "NOTE", text: "x" }]),
      () => store.editEvent(1, { type: "NOTE", text: "x" }),
      () => store.setDeleted(1, true),
      () => store.setTapDeleted("t", true),
      () => store.saveLineTemplate(lineup),
      () => store.createGame("2026-12-20", "o"),
      () => store.startGame("g", lineup),
      () => store.finishGame("g"),
      () => store.deleteGame("g"),
      () => store.upsertPlayers([{ number: 1, name: "A", position: "F" }]),
      () => store.setPlayerActive("p", false),
      () => store.findOrCreateOpponent("Hawks"),
      () => restoreAll(store, { app: "bench", version: 1, exportedAt: 0, players: [], opponents: [], games: [], lineTemplate: null, events: [] }),
    ];
    for (const write of writes) await expect(write()).rejects.toBeInstanceOf(ReadOnlyError);
    expect(await exportAll(store)).toMatchObject({ players: [], games: [], events: [] });
  });
});

describe("backup reminder (D22)", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 100 * DAY;
  test("reminds after a week of unsaved changes, at most once a day, never mid-game", () => {
    expect(shouldRemindBackup({ now, gameLive: false, lastWriteAt: now - DAY })).toBe(true);
    expect(shouldRemindBackup({ now, gameLive: false, lastWriteAt: now - DAY, lastBackupAt: now - 8 * DAY })).toBe(true);
    expect(shouldRemindBackup({ now, gameLive: true, lastWriteAt: now - DAY })).toBe(false);
    expect(shouldRemindBackup({ now, gameLive: false, lastWriteAt: now - DAY, lastBackupAt: now - 3 * DAY })).toBe(false);
    expect(shouldRemindBackup({ now, gameLive: false, lastWriteAt: now - 9 * DAY, lastBackupAt: now - 8 * DAY })).toBe(false);
    expect(shouldRemindBackup({ now, gameLive: false, lastWriteAt: now - DAY, lastRemindedAt: now - 2 * 60 * 60 * 1000 })).toBe(false);
    expect(shouldRemindBackup({ now, gameLive: false })).toBe(false);
  });
});
