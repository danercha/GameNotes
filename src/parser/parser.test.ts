import { describe as group, expect, test } from "bun:test";
import type { EventPayload, Lineup, Period } from "../engine/types";
import { describe } from "../ui/logic";
import { parse, type ParseContext } from "./parse";
import phrases from "./phrases.json";

const roster = [4, 6, 7, 8, 9, 12, 17, 19, 22, 27, 30, 31, 44].map((n) => ({ playerId: `p${n}`, number: n }));
const lineup: Lineup = {
  lines: ["L1", "L2", "L3", "L4"].map((name) => ({ name, forwards: [] })),
  dPairs: ["D1", "D2", "D3"].map((name) => ({ name, defense: [] })),
  goalie: "p31",
  pp: ["PP1", "PP2"].map((name) => ({ name, forwards: [], defense: [] })),
  pk: ["PK1", "PK2"].map((name) => ({ name, forwards: [], defense: [] })),
};
const live: ParseContext = { roster, lineup, period: 1, intermission: false };
const num = (id: string) => `#${id.slice(1)}`;

/** The event list's wording, so a row reads like what the coach sees. */
function show(payloads: EventPayload[]): string {
  return payloads
    .map((p) => (p.type === "UNRESOLVED" ? `? ${p.question} [${p.candidates.map((c) => describe(c, num)).join(" | ")}]` : describe(p, num)))
    .join(" | ");
}

type Row = { said: string; logs: string; intermissionAfter?: Period };
const run = (row: Row) =>
  show(parse(row.said, row.intermissionAfter ? { ...live, period: row.intermissionAfter, intermission: true } : live).payloads);

group("sample phrases (all must pass)", () => {
  for (const row of phrases.sample as Row[]) {
    test(row.said, () => expect(run(row)).toBe(row.logs));
  }
});

// D9: real phrases are measured, not tuned to; 85% is the bar.
test.skipIf(phrases.live.length === 0)("real game phrases: at least 85% read correctly", () => {
  const rows = phrases.live as Row[];
  const misses = rows.filter((r) => run(r) !== r.logs).map((r) => `${r.said} → ${run(r)} (wanted ${r.logs})`);
  const rate = (rows.length - misses.length) / rows.length;
  if (rate < 0.85) console.log(misses.join("\n"));
  expect(rate).toBeGreaterThanOrEqual(0.85);
});

group("rules", () => {
  test("empty text logs nothing", () => {
    expect(parse("   ", live).payloads).toEqual([]);
    expect(parse("Note", live).payloads).toEqual([]);
  });

  test("a forced note keeps event words as spoken", () => {
    expect(parse("note goal 17 penalty", live).payloads).toEqual([{ type: "NOTE", text: "goal 17 penalty" }]);
  });

  test("a number off the roster is saved as #N?, not asked about (D8)", () => {
    expect(parse("we scored 88 from 9", live).payloads).toEqual([
      { type: "GOAL_FOR", scorer: { unknownNumber: 88 }, assists: [{ playerId: "p9" }] },
    ]);
  });

  test("text with opponent words is flagged so the card can offer 'It's a note'", () => {
    expect(parse("their 22 scored", live).opponentWords).toBe(true);
    expect(parse("we scored 9", live).opponentWords).toBe(false);
  });

  test("unit names never change our lines when said about them", () => {
    expect(parse("their PP1", live).payloads[0]!.type).toBe("OPP_NOTE");
  });

  test("one bad clause makes the whole sentence a note, never half-logged", () => {
    expect(parse("L2, the crowd is loud", live).payloads).toEqual([{ type: "NOTE", text: "L2, the crowd is loud" }]);
  });

  test("ending a period that already ended asks instead", () => {
    expect(parse("end of the period", { ...live, intermission: true }).payloads[0]!.type).toBe("UNRESOLVED");
  });

  test("lines can't change before they're set", () => {
    expect(parse("L1", { ...live, lineup: null }).payloads[0]!.type).toBe("UNRESOLVED");
  });
});
