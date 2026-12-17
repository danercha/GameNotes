import Dexie, { type EntityTable } from "dexie";
import { replay } from "../engine/replay";
import type { EventPayload, GameEvent, Lineup, PlayerId } from "../engine/types";
import { replaceUnknown } from "../engine/refs";

export interface Player {
  playerId: PlayerId;
  number: number;
  name: string;
  position: "F" | "D" | "G";
  active: boolean;
}

export interface Opponent {
  opponentId: string;
  name: string;
  aliases: string[];
}

/** A game's status (pregame / live / final) comes from replaying its events, never stored here. */
export interface Game {
  gameId: string;
  /** ISO date, e.g. "2026-12-20". */
  date: string;
  opponentId: string;
}

interface LineTemplateRow {
  key: "default";
  lineup: Lineup;
}

export type MetaKey = "lastWriteAt" | "lastBackupAt" | "lastBackupRemindedAt" | "preRestoreSnapshot";
interface MetaRow {
  key: MetaKey;
  value: number | string;
}

export const DB_NAME = "bench";

export class BenchDB extends Dexie {
  players!: EntityTable<Player, "playerId">;
  opponents!: EntityTable<Opponent, "opponentId">;
  games!: EntityTable<Game, "gameId">;
  lineTemplate!: EntityTable<LineTemplateRow, "key">;
  events!: EntityTable<GameEvent, "id">;
  meta!: EntityTable<MetaRow, "key">;

  constructor(name = DB_NAME) {
    super(name);
    // Every schema change ships a new version() with an upgrade, and store.test.ts
    // keeps a frozen copy of each older schema to prove saved games still open.
    this.version(1).stores({
      players: "playerId, number",
      opponents: "opponentId, name, *aliases",
      games: "gameId, opponentId, date",
      lineTemplate: "key",
      events: "++id, [gameId+seq], gameId, tapId",
    });
    // v2: backup bookkeeping (D2, D22). New table only; no data to migrate.
    this.version(2).stores({ meta: "key" });
  }
}

export type NewEvent = Omit<GameEvent, "id">;

/** Thrown for any write while the app runs in a Safari tab instead of from the Home Screen (D4). */
export class ReadOnlyError extends Error {
  constructor() {
    super("Install Bench to your Home Screen to log games.");
    this.name = "ReadOnlyError";
  }
}

export class Store {
  constructor(
    readonly db: BenchDB,
    private now: () => number = Date.now,
    private canWrite: () => boolean = () => true,
  ) {}

  get writable(): boolean {
    return this.canWrite();
  }

  // ---- events -------------------------------------------------------------

  /**
   * Writes every event from one Log tap in a single transaction: all of them or none (D7).
   * Each row gets the next seq and the game's current period.
   */
  async appendEvents(gameId: string, payloads: EventPayload[], tapId: string = crypto.randomUUID()): Promise<GameEvent[]> {
    this.assertWritable();
    return this.db.transaction("rw", this.db.events, this.db.meta, async () => {
      const existing = await this.listEvents(gameId);
      let period = replay(existing).period ?? 1;
      let seq = existing.reduce((max, e) => Math.max(max, e.seq), 0);
      const wallTime = this.now();
      const rows: NewEvent[] = payloads.map((payload) => {
        // A period start belongs to the period it starts.
        if (payload.type === "PERIOD_START") period = payload.period;
        return { gameId, seq: ++seq, period, wallTime, tapId, deleted: false, payload };
      });
      const ids = await this.db.events.bulkAdd(rows as GameEvent[], { allKeys: true });
      await this.touch();
      return rows.map((r, i) => ({ ...r, id: ids[i] as number }));
    });
  }

  listEvents(gameId: string): Promise<GameEvent[]> {
    return this.db.events.where("[gameId+seq]").between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).toArray();
  }

  /** Corrections change the row in place; its seq never moves (D11). */
  async editEvent(id: number, payload: EventPayload): Promise<void> {
    await this.write(this.db.events, () => this.db.events.update(id, { payload }));
  }

  async setDeleted(id: number, deleted: boolean): Promise<void> {
    await this.write(this.db.events, () => this.db.events.update(id, { deleted }));
  }

  /** ✕ on an undo card deletes every event from that Log tap (D8). */
  async setTapDeleted(tapId: string, deleted: boolean): Promise<void> {
    await this.write(this.db.events, () => this.db.events.where("tapId").equals(tapId).modify({ deleted }));
  }

  /** "It's a note" on an undo card: that tap's events are deleted and the note added, together. */
  async replaceTap(gameId: string, tapId: string, payloads: EventPayload[]): Promise<GameEvent[]> {
    this.assertWritable();
    return this.db.transaction("rw", this.db.events, this.db.meta, async () => {
      await this.db.events.where("tapId").equals(tapId).modify({ deleted: true });
      return this.appendEvents(gameId, payloads);
    });
  }

  /**
   * The "#23?" fix-up: points every slot for that number in this game at a roster
   * player, adding the player first when given a name.
   */
  async resolveUnknownNumber(gameId: string, number: number, who: PlayerId | Omit<Player, "playerId" | "active" | "number">): Promise<void> {
    this.assertWritable();
    await this.db.transaction("rw", this.db.players, this.db.events, this.db.meta, async () => {
      let playerId: PlayerId;
      if (typeof who === "string") playerId = who;
      else {
        if (await this.db.players.where("number").equals(number).first()) throw new Error(`#${number} is already on the roster.`);
        playerId = crypto.randomUUID();
        await this.db.players.add({ ...who, number, playerId, active: true });
      }
      for (const e of await this.listEvents(gameId)) {
        const payload = replaceUnknown(e.payload, number, playerId);
        if (payload !== e.payload) await this.db.events.update(e.id, { payload });
      }
      await this.touch();
    });
  }

  // ---- lineups and games --------------------------------------------------

  async getLineTemplate(): Promise<Lineup | null> {
    return (await this.db.lineTemplate.get("default"))?.lineup ?? null;
  }

  async saveLineTemplate(lineup: Lineup): Promise<void> {
    await this.write(this.db.lineTemplate, () => this.db.lineTemplate.put({ key: "default", lineup }));
  }

  async createGame(date: string, opponentId: string): Promise<Game> {
    const game: Game = { gameId: crypto.randomUUID(), date, opponentId };
    await this.write(this.db.games, () => this.db.games.add(game));
    return game;
  }

  listGames(): Promise<Game[]> {
    return this.db.games.orderBy("date").reverse().toArray();
  }

  /** "Start game": the starting lineup, saved as the template too (D19), then period 1 (D6). */
  async startGame(gameId: string, lineup: Lineup): Promise<GameEvent[]> {
    this.assertWritable();
    return this.db.transaction("rw", this.db.events, this.db.lineTemplate, this.db.meta, async () => {
      await this.saveLineTemplate(lineup);
      return this.appendEvents(gameId, [
        { type: "LINEUP_SET", lineup },
        { type: "PERIOD_START", period: 1 },
      ]);
    });
  }

  /** "Final": ends the game and carries its last lineup over as next game's starting lines (D19). */
  async finishGame(gameId: string): Promise<void> {
    this.assertWritable();
    await this.db.transaction("rw", this.db.events, this.db.lineTemplate, this.db.meta, async () => {
      await this.appendEvents(gameId, [{ type: "GAME_END" }]);
      const lineup = replay(await this.listEvents(gameId)).lineup;
      if (lineup) await this.saveLineTemplate(lineup);
    });
  }

  /** Removes a game and all its events (e.g. a practice or test game). Other games are untouched. */
  async deleteGame(gameId: string): Promise<void> {
    this.assertWritable();
    await this.db.transaction("rw", this.db.games, this.db.events, this.db.meta, async () => {
      await this.db.events.where("gameId").equals(gameId).delete();
      await this.db.games.delete(gameId);
      await this.touch();
    });
  }

  // ---- roster and opponents ----------------------------------------------

  listPlayers(): Promise<Player[]> {
    return this.db.players.orderBy("number").toArray();
  }

  /** Adds new players and updates existing ones with the same number. */
  async upsertPlayers(players: Omit<Player, "playerId" | "active">[]): Promise<void> {
    await this.write(this.db.players, async () => {
      const existing = await this.db.players.toArray();
      const byNumber = new Map(existing.map((p) => [p.number, p]));
      await this.db.players.bulkPut(
        players.map((p) => ({ ...p, playerId: byNumber.get(p.number)?.playerId ?? crypto.randomUUID(), active: true })),
      );
    });
  }

  async setPlayerActive(playerId: PlayerId, active: boolean): Promise<void> {
    await this.write(this.db.players, () => this.db.players.update(playerId, { active }));
  }

  listOpponents(): Promise<Opponent[]> {
    return this.db.opponents.orderBy("name").toArray();
  }

  /** Reuses an opponent whose name or alias matches (ignoring case and spacing), else creates one. */
  async findOrCreateOpponent(name: string): Promise<Opponent> {
    this.assertWritable();
    const clean = name.trim().replace(/\s+/g, " ");
    const key = clean.toLowerCase();
    const all = await this.db.opponents.toArray();
    const match = all.find((o) => [o.name, ...o.aliases].some((n) => n.toLowerCase() === key));
    if (match) return match;
    const opponent: Opponent = { opponentId: crypto.randomUUID(), name: clean, aliases: [] };
    await this.write(this.db.opponents, () => this.db.opponents.add(opponent));
    return opponent;
  }

  // ---- bookkeeping --------------------------------------------------------

  async getMeta(key: MetaKey): Promise<number | string | undefined> {
    return (await this.db.meta.get(key))?.value;
  }

  async setMeta(key: MetaKey, value: number | string): Promise<void> {
    await this.db.meta.put({ key, value });
  }

  assertWritable() {
    if (!this.canWrite()) throw new ReadOnlyError();
  }

  private async write<T>(table: Dexie.Table, fn: () => Promise<T>): Promise<T> {
    this.assertWritable();
    return this.db.transaction("rw", table, this.db.meta, async () => {
      const result = await fn();
      await this.touch();
      return result;
    });
  }

  /** Records that data changed, for the backup reminder (D22). */
  private touch() {
    return this.db.meta.put({ key: "lastWriteAt", value: this.now() });
  }
}
