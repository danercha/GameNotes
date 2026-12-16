import type { GameEvent, Lineup } from "../engine/types";
import type { Game, Opponent, Player, Store } from "./db";

/** Backup file format version. Bump it (and keep reading old ones) when the shape changes. */
export const BACKUP_VERSION = 1;

export interface Backup {
  app: "bench";
  version: number;
  exportedAt: number;
  players: Player[];
  opponents: Opponent[];
  games: Game[];
  lineTemplate: Lineup | null;
  events: GameEvent[];
}

export interface BackupSummary {
  games: number;
  players: number;
  latestGameDate: string | null;
}

export async function exportAll(store: Store, now = Date.now()): Promise<Backup> {
  const { db } = store;
  return db.transaction("r", [db.players, db.opponents, db.games, db.lineTemplate, db.events], async () => ({
    app: "bench" as const,
    version: BACKUP_VERSION,
    exportedAt: now,
    players: await db.players.toArray(),
    opponents: await db.opponents.toArray(),
    games: await db.games.toArray(),
    lineTemplate: (await db.lineTemplate.get("default"))?.lineup ?? null,
    events: await db.events.toArray(),
  }));
}

export function summarize(b: Pick<Backup, "games" | "players">): BackupSummary {
  const dates = b.games.map((g) => g.date).sort();
  return { games: b.games.length, players: b.players.length, latestGameDate: dates.at(-1) ?? null };
}

export class InvalidBackupError extends Error {
  constructor(reason: string) {
    super(`This isn't a Bench backup this version can read: ${reason}.`);
    this.name = "InvalidBackupError";
  }
}

/** Checks a file's contents before anything is written (D2). */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new InvalidBackupError("the file isn't valid JSON");
  }
  if (!isObject(data) || data.app !== "bench") throw new InvalidBackupError("it wasn't made by Bench");
  if (data.version !== BACKUP_VERSION) throw new InvalidBackupError(`unknown backup version ${String(data.version)}`);
  for (const key of ["players", "opponents", "games", "events"] as const) {
    if (!Array.isArray(data[key])) throw new InvalidBackupError(`"${key}" is missing`);
  }
  const events = data.events as unknown[];
  if (!events.every((e) => isObject(e) && typeof e.gameId === "string" && typeof e.seq === "number" && isObject(e.payload) && typeof e.payload.type === "string")) {
    throw new InvalidBackupError("some events are damaged");
  }
  return data as unknown as Backup;
}

/**
 * Restore replaces everything (D21): a safety copy of the current data is kept on the phone,
 * then all tables are replaced in one transaction, so a failure leaves the phone unchanged.
 * Returns the safety copy so the screen can offer to share it.
 */
export async function restoreAll(store: Store, backup: Backup, now = Date.now()): Promise<Backup> {
  store.assertWritable();
  const { db } = store;
  const safety = await exportAll(store, now);
  await db.transaction("rw", [db.players, db.opponents, db.games, db.lineTemplate, db.events, db.meta], async () => {
    await db.meta.put({ key: "preRestoreSnapshot", value: JSON.stringify(safety) });
    await Promise.all([db.players.clear(), db.opponents.clear(), db.games.clear(), db.lineTemplate.clear(), db.events.clear()]);
    await db.players.bulkAdd(backup.players);
    await db.opponents.bulkAdd(backup.opponents);
    await db.games.bulkAdd(backup.games);
    if (backup.lineTemplate) await db.lineTemplate.put({ key: "default", lineup: backup.lineTemplate });
    await db.events.bulkAdd(backup.events);
    // The phone now matches a backup, so nothing is unsaved.
    await db.meta.put({ key: "lastWriteAt", value: now });
    await db.meta.put({ key: "lastBackupAt", value: now });
  });
  return safety;
}

export function backupFileName(now = new Date()): string {
  return `bench-backup-${now.toISOString().slice(0, 10)}.json`;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
