import Dexie, { type EntityTable } from "dexie";
import { replay } from "../engine/replay";
import type { EventPayload, GameEvent, Lineup, PlayerId } from "../engine/types";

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

export const DB_NAME = "bench";

export class BenchDB extends Dexie {
  players!: EntityTable<Player, "playerId">;
  opponents!: EntityTable<Opponent, "opponentId">;
  games!: EntityTable<Game, "gameId">;
  lineTemplate!: EntityTable<LineTemplateRow, "key">;
  events!: EntityTable<GameEvent, "id">;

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
  }
}

export type NewEvent = Omit<GameEvent, "id">;

export class Store {
  constructor(
    readonly db: BenchDB,
    private now: () => number = Date.now,
  ) {}

  /**
   * Writes every event from one Log tap in a single transaction: all of them or none (D7).
   * Each row gets the next seq and the game's current period.
   */
  async appendEvents(gameId: string, payloads: EventPayload[], tapId: string = crypto.randomUUID()): Promise<GameEvent[]> {
    return this.db.transaction("rw", this.db.events, async () => {
      const existing = await this.listEvents(gameId);
      const period = replay(existing).period ?? 1;
      let seq = existing.reduce((max, e) => Math.max(max, e.seq), 0);
      const wallTime = this.now();
      const rows: NewEvent[] = payloads.map((payload) => ({
        gameId,
        seq: ++seq,
        period,
        wallTime,
        tapId,
        deleted: false,
        payload,
      }));
      const ids = await this.db.events.bulkAdd(rows as GameEvent[], { allKeys: true });
      return rows.map((r, i) => ({ ...r, id: ids[i] as number }));
    });
  }

  listEvents(gameId: string): Promise<GameEvent[]> {
    return this.db.events.where("[gameId+seq]").between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).toArray();
  }

  /** Corrections change the row in place; its seq never moves (D11). */
  async editEvent(id: number, payload: EventPayload): Promise<void> {
    await this.db.events.update(id, { payload });
  }

  async setDeleted(id: number, deleted: boolean): Promise<void> {
    await this.db.events.update(id, { deleted });
  }

  /** ✕ on an undo card deletes every event from that Log tap (D8). */
  async setTapDeleted(tapId: string, deleted: boolean): Promise<void> {
    await this.db.events.where("tapId").equals(tapId).modify({ deleted });
  }

  async getLineTemplate(): Promise<Lineup | null> {
    return (await this.db.lineTemplate.get("default"))?.lineup ?? null;
  }

  async saveLineTemplate(lineup: Lineup): Promise<void> {
    await this.db.lineTemplate.put({ key: "default", lineup });
  }

  async createGame(date: string, opponentId: string): Promise<Game> {
    const game: Game = { gameId: crypto.randomUUID(), date, opponentId };
    await this.db.games.add(game);
    return game;
  }

  /** "Start game": the starting lineup from the template, then period 1 (D6). */
  async startGame(gameId: string, lineup: Lineup): Promise<GameEvent[]> {
    return this.appendEvents(gameId, [
      { type: "LINEUP_SET", lineup },
      { type: "PERIOD_START", period: 1 },
    ]);
  }

  /** "Final": ends the game and carries its last lineup over as next game's starting lines (D19). */
  async finishGame(gameId: string): Promise<void> {
    await this.db.transaction("rw", this.db.events, this.db.lineTemplate, async () => {
      await this.appendEvents(gameId, [{ type: "GAME_END" }]);
      const lineup = replay(await this.listEvents(gameId)).lineup;
      if (lineup) await this.saveLineTemplate(lineup);
    });
  }
}
