import type { EventPayload, GameEvent } from "../engine/types";
import { parse as realParse, type ParseContext, type ParseResult } from "../parser/parse";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * iOS can still be typing dictated words when Log is tapped. Waits until the text has
 * stopped changing for `quietMs` (at most `maxMs`), then returns it (D24).
 */
export async function waitForSettle(read: () => string, { quietMs = 300, maxMs = 1000, stepMs = 50 } = {}, wait = sleep): Promise<string> {
  let last = read();
  let quiet = 0;
  for (let waited = 0; quiet < quietMs && waited < maxMs; waited += stepMs) {
    await wait(stepMs);
    const now = read();
    if (now === last) quiet += stepMs;
    else {
      last = now;
      quiet = 0;
    }
  }
  return last;
}

export type LogOutcome = { kind: "empty" } | { kind: "saved"; text: string; saved: GameEvent[]; result: ParseResult };

/**
 * The Log button's rules (D7): one save at a time (a double tap logs once), all events
 * from one tap saved together, and a parser crash saves the words as a note. A failed
 * save throws, so the screen keeps the text and shows "Not saved".
 */
export function makeLogger(deps: {
  read: () => string;
  context: () => ParseContext;
  append: (payloads: EventPayload[]) => Promise<GameEvent[]>;
  settle?: (read: () => string) => Promise<string>;
  parse?: typeof realParse;
}) {
  const settle = deps.settle ?? ((read) => waitForSettle(read));
  const parse = deps.parse ?? realParse;
  let busy = false;
  return async function log(): Promise<LogOutcome | null> {
    if (busy) return null;
    busy = true;
    try {
      const text = (await settle(deps.read)).trim();
      if (!text) return { kind: "empty" };
      let result: ParseResult;
      try {
        result = parse(text, deps.context());
      } catch (e) {
        console.error(e);
        result = { payloads: [{ type: "NOTE", text }], opponentWords: false };
      }
      if (result.payloads.length === 0) return { kind: "empty" };
      const saved = await deps.append(result.payloads);
      return { kind: "saved", text, saved, result };
    } finally {
      busy = false;
    }
  };
}
