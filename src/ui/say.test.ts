import { describe, expect, test } from "bun:test";
import type { EventPayload, GameEvent } from "../engine/types";
import type { ParseContext } from "../parser/parse";
import { makeLogger, waitForSettle } from "./say";

const context = (): ParseContext => ({ roster: [{ playerId: "p9", number: 9 }], lineup: null, period: 1, intermission: false });
const rows = (payloads: EventPayload[]) => payloads.map((payload, i) => ({ id: i + 1, payload }) as GameEvent);
const now = (text: string) => async () => text;

describe("settle wait (D24)", () => {
  test("waits for dictation that is still arriving, then reads the whole sentence", async () => {
    let text = "we scored";
    let clock = 0;
    const wait = async (ms: number) => {
      clock += ms;
      if (clock === 150) text = "we scored 9";
    };
    expect(await waitForSettle(() => text, {}, wait)).toBe("we scored 9");
    expect(clock).toBe(450); // 150 until the last change, then 300 quiet
  });

  test("gives up after a second if the text keeps changing", async () => {
    let clock = 0;
    const wait = async (ms: number) => void (clock += ms);
    await waitForSettle(() => String(clock), {}, wait);
    expect(clock).toBe(1000);
  });
});

describe("Log (D7)", () => {
  test("a double tap logs once", async () => {
    let writes = 0;
    let release!: () => void;
    const log = makeLogger({
      read: () => "we scored 9",
      context,
      settle: now("we scored 9"),
      append: async (p) => {
        writes++;
        await new Promise<void>((r) => (release = r));
        return rows(p);
      },
    });
    const first = log();
    expect(await log()).toBeNull();
    await Promise.resolve();
    release();
    expect((await first)?.kind).toBe("saved");
    expect(writes).toBe(1);
  });

  test("a failed save throws (text kept on screen), and tapping Log again retries", async () => {
    let fail = true;
    const log = makeLogger({
      read: () => "we scored 9",
      context,
      settle: now("we scored 9"),
      append: async (p) => {
        if (fail) throw new Error("disk full");
        return rows(p);
      },
    });
    await expect(log()).rejects.toThrow("disk full");
    fail = false;
    expect(await log()).toMatchObject({ kind: "saved", text: "we scored 9" });
  });

  test("if the parser crashes, the words are saved as a note", async () => {
    let saved: EventPayload[] = [];
    const log = makeLogger({
      read: () => "something odd",
      context,
      settle: now("something odd"),
      parse: () => {
        throw new Error("bug");
      },
      append: async (p) => {
        saved = p;
        return rows(p);
      },
    });
    const origError = console.error;
    console.error = () => {};
    try {
      await log();
    } finally {
      console.error = origError;
    }
    expect(saved).toEqual([{ type: "NOTE", text: "something odd" }]);
  });

  test("an empty box saves nothing", async () => {
    let writes = 0;
    const log = makeLogger({ read: () => " ", context, settle: now(" "), append: async (p) => (writes++, rows(p)) });
    expect(await log()).toEqual({ kind: "empty" });
    expect(writes).toBe(0);
  });
});
