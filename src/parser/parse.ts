import type { EventPayload, Lineup, Period, PlayerId, PlayerRef, Strength } from "../engine/types";

// Turns one dictated sentence into events. No UI or storage here; parser.test.ts
// holds the phrase set it is measured on (D9).
//
// Matching order, first match wins (design doc "Voice parser"):
//   1. "scout …" → OPP_NOTE, "note …" → NOTE, words kept as spoken
//   2. events: units, goals, penalties, strength, goalie, periods
//      - unit names and goalie changes only ever mean OUR team
//      - text with an opponent word is an event only if it is 6 words or fewer
//   3. text starting with their / they / them / opponent → OPP_NOTE
//   4. everything else → NOTE
// "Unsure" (D8) = a required detail is missing or the side is unknown → UNRESOLVED.
// A number not on the roster is not unsure: it becomes { unknownNumber } ("#23?").

export interface ParseContext {
  roster: { playerId: PlayerId; number: number }[];
  lineup: Lineup | null;
  period: Period | null;
  intermission: boolean;
}

export interface ParseResult {
  payloads: EventPayload[];
  /** The words mentioned the other team, so the undo card offers "It's a note". */
  opponentWords: boolean;
}

/** Canonical names, also used by the penalty sheets. */
export const INFRACTIONS = [
  "tripping",
  "hooking",
  "slashing",
  "holding",
  "interference",
  "roughing",
  "high-sticking",
  "cross-checking",
  "too many men",
  "delay of game",
  "boarding",
  "elbowing",
  "charging",
  "kneeing",
  "checking from behind",
  "head contact",
  "embellishment",
  "fighting",
  "unsportsmanlike",
  "misconduct",
  "other",
];

const INFRACTION_WORDS: [RegExp, string][] = [
  [/\btrip(s|ped|ping)?\b/, "tripping"],
  [/\bhook(s|ed|ing)?\b/, "hooking"],
  [/\bhigh stick(s|ed|ing)?\b/, "high-sticking"],
  [/\bcross ?check(s|ed|ing)?\b/, "cross-checking"],
  [/\bslash(es|ed|ing)?\b/, "slashing"],
  [/\bhold(s|ing)?\b/, "holding"],
  [/\binterfer(e|ed|es|ing|ence)\b/, "interference"],
  [/\brough(ed|ing)?\b/, "roughing"],
  [/\btoo many (men|players)\b/, "too many men"],
  [/\bdelay of game\b|\bdelay\b/, "delay of game"],
  [/\bboard(ed|ing)\b/, "boarding"],
  [/\belbow(s|ed|ing)?\b/, "elbowing"],
  [/\bcharg(e|ed|ing)\b/, "charging"],
  [/\bknee(d|ing)?\b/, "kneeing"],
  [/\b(check(ing)?|hit(ting)?) from behind\b/, "checking from behind"],
  [/\bhead (contact|shot|check)\b/, "head contact"],
  [/\bembellish(ment|ing)?\b|\bdiv(e|ed|ing)\b/, "embellishment"],
  [/\bfight(s|ing)?\b/, "fighting"],
  [/\bunsportsman(like)?\b/, "unsportsmanlike"],
  [/\bmisconduct\b/, "misconduct"],
];

const UNITS = new Set(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]);
const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4 };

const US = new Set(["we", "us", "our", "ours", "we're"]);
const THEM = new Set(["they", "them", "their", "theirs", "they're", "theyre", "opponent", "opponents"]);
const FILLER = new Set(["um", "uh", "umm", "okay", "ok", "so", "and", "number", "the", "a", "is", "was", "by"]);
const GOAL_WORDS = new Set(["goal", "goals", "scored", "score", "scores", "scoring", "scorer"]);
const ASSIST_WORDS = new Set(["assist", "assists", "assisted", "from", "helper", "helpers"]);
const PENALTY_WORDS = /\b(penalty|penalties|penalized|minor|major|double minor|in the box|to the box)\b/;
const OPP_PREFIX = /^(their|they|them|they're|theyre|opponents?)\b/;
const MAX_OPPONENT_EVENT_WORDS = 6;
/** Habits, not happenings: "their 22 scored twice last game" is scouting. */
const SCOUTING_WORDS = new Set(["twice", "always", "likes", "lot", "tends", "usually", "often", "last", "every", "never", "keeps"]);

export function parse(text: string, ctx: ParseContext): ParseResult {
  const raw = text.trim().replace(/\s+/g, " ");
  if (!raw) return { payloads: [], opponentWords: false };

  // 1. Forced notes keep the words exactly as spoken.
  const forced = raw.match(/^(scout(?:ing)?|notes?)\b[\s:,.\-]*/i);
  if (forced) {
    const rest = raw.slice(forced[0].length).trim();
    const type = forced[1]!.toLowerCase().startsWith("scout") ? "OPP_NOTE" : "NOTE";
    return { payloads: rest ? [{ type, text: rest }] : [], opponentWords: false };
  }

  // 2. Events, one per clause; every clause must be an event or the whole text is a note.
  const clauses = splitClauses(raw);
  const payloads: EventPayload[] = [];
  let opponentWords = false;
  for (const clause of clauses) {
    const words = tokens(clause);
    if (words.some((w) => THEM.has(w))) opponentWords = true;
    if (words.every((w) => FILLER.has(w))) continue;
    const event = parseClause(words, clause, ctx);
    if (!event) return note(raw);
    payloads.push(event);
  }
  return { payloads, opponentWords };
}

// 3 and 4.
function note(raw: string): ParseResult {
  return { payloads: [asNote(raw)], opponentWords: false };
}

/** Words that aren't an event: a scouting note if they start with an opponent word, else a note. */
export function asNote(text: string): EventPayload {
  return { type: OPP_PREFIX.test(text.trim().toLowerCase()) ? "OPP_NOTE" : "NOTE", text: text.trim() };
}

/** Splits on sentence punctuation and "then"; an "assist …" or numbers-only clause rejoins the one before. */
function splitClauses(raw: string): string[] {
  const parts = raw
    .split(/[.;,!?]+|\band then\b|\bthen\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    const words = tokens(part);
    // iPhone adds a period when you pause: "We scored. 17 from 9." is one goal.
    const continues = out.length > 0 && words.every((w) => /^\d+$/.test(w) || ASSIST_WORDS.has(w) || w === "unassisted" || FILLER.has(w));
    if (continues) out[out.length - 1] += ` ${part}`;
    else out.push(part);
  }
  return out;
}

/** Lower-case words with number words turned into digits and "PP1" split into "pp 1". */
export function tokens(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/'s\b/g, "")
    .replace(/#/g, " number ")
    .replace(/\bno\.\s*(?=\d)/g, " number ")
    .replace(/\b([a-z]+)(\d+)\b/g, "$1 $2")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\bpenalty kill\b/g, "pk")
    .replace(/\bpower play\b/g, "pp")
    .replace(/\bshort handed\b/g, "shorthanded")
    .replace(/\beven strength\b/g, "even");
  const words = cleaned.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w in TENS) {
      const next = words[i + 1];
      if (next && UNITS.has(next)) {
        out.push(String(TENS[w]! + NUMBER_WORDS[next]!));
        i++;
      } else out.push(String(TENS[w]));
    } else if (w in NUMBER_WORDS) out.push(String(NUMBER_WORDS[w]));
    else out.push(w);
  }
  return out;
}

function parseClause(words: string[], clause: string, ctx: ParseContext): EventPayload | null {
  const meaningful = words.filter((w) => !FILLER.has(w));
  if (meaningful.length === 0) return null;
  const mentionsThem = words.some((w) => THEM.has(w));
  // Guard: longer text about the other team is scouting, not an event.
  if (mentionsThem && (meaningful.length > MAX_OPPONENT_EVENT_WORDS || meaningful.some((w) => SCOUTING_WORDS.has(w)))) return null;
  const joined = ` ${words.join(" ")} `;

  if (!mentionsThem) {
    const unit = unitChange(meaningful, ctx, clause);
    if (unit) return unit;
  }
  if (meaningful.some((w) => GOAL_WORDS.has(w))) return goal(words, joined, clause, ctx);
  if (PENALTY_WORDS.test(joined) || INFRACTION_WORDS.some(([re]) => re.test(joined))) return penalty(words, joined, clause, ctx);
  const strength = strengthChange(meaningful, mentionsThem);
  if (strength) return strength;
  if (!mentionsThem) {
    const goalie = goalieChange(words, joined, clause, ctx);
    if (goalie) return goalie;
  }
  return periodEvent(words, joined, clause, ctx);
}

// ---- line changes ---------------------------------------------------------

const UNIT_FILLER = new Set(["line", "lines", "change", "on", "out", "go", "put", "up", "next", "ice", "with", "to", "pair", "pairs", "unit", "now", "get"]);

/** "L2 D1", "line two dee one", "PP one", "second line": every word must be a unit or filler. */
function unitChange(words: string[], ctx: ParseContext, clause: string): EventPayload | null {
  const names: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const n = words[i + 1];
    const kind = w === "l" || w === "el" || (w === "line" && n && /^\d$/.test(n)) ? "L"
      : w === "d" || w === "dee" || w === "de" ? "D"
      : w === "pp" ? "PP"
      : w === "pk" ? "PK"
      : null;
    if (kind && n && /^\d$/.test(n)) {
      names.push(`${kind}${n}`);
      i++;
      continue;
    }
    if (w in ORDINALS && n) {
      const kind2 = n === "line" ? "L" : n === "pair" || n === "d" || n === "dee" ? "D" : n === "pp" ? "PP" : n === "pk" ? "PK" : null;
      if (kind2) {
        names.push(`${kind2}${ORDINALS[w]}`);
        i++;
        continue;
      }
    }
    if (UNIT_FILLER.has(w)) continue;
    return null;
  }
  if (names.length === 0) return null;
  if (!ctx.lineup) return unresolved(clause, "Lines aren't set yet.");

  const { lineup } = ctx;
  const special = names.filter((n) => [...lineup.pp, ...lineup.pk].some((u) => u.name === n));
  const fwd = names.filter((n) => lineup.lines.some((l) => l.name === n));
  const def = names.filter((n) => lineup.dPairs.some((d) => d.name === n));
  const unknown = names.filter((n) => !special.includes(n) && !fwd.includes(n) && !def.includes(n));
  if (unknown.length) return unresolved(clause, `There's no ${unknown.join(", ")}.`);
  if (special.length === 1 && names.length === 1) return { type: "LINE_CHANGE", specialUnit: special[0] };
  if (special.length || fwd.length > 1 || def.length > 1) return unresolved(clause, "Which unit is going on?");
  return { type: "LINE_CHANGE", ...(fwd[0] ? { forwardUnit: fwd[0] } : {}), ...(def[0] ? { defenseUnit: def[0] } : {}) };
}

// ---- goals ----------------------------------------------------------------

function goal(words: string[], joined: string, clause: string, ctx: ParseContext): EventPayload {
  const markerAt = words.findIndex((w) => ASSIST_WORDS.has(w));
  const nums = numbersIn(words);
  const before = markerAt < 0 ? nums.map((n) => n.value) : nums.filter((n) => n.at < markerAt).map((n) => n.value);
  const after = markerAt < 0 ? [] : nums.filter((n) => n.at > markerAt).map((n) => n.value);
  const scorer = before[0];
  const assists = [...before.slice(1), ...after].slice(0, 2);

  let side = goalSide(words);
  // Only our goals have assists.
  if (!side && (markerAt >= 0 || assists.length > 0 || words.includes("unassisted"))) side = "us";

  const said: Strength | undefined = /\b(pp|power play)\b/.test(joined) ? "PP" : /\b(shorthanded|shorty)\b/.test(joined) ? "PK" : /\beven\b/.test(joined) ? "EV" : undefined;
  const flip = (s: Strength): Strength => (s === "PP" ? "PK" : s === "PK" ? "PP" : "EV");

  const goalFor = (n: number): EventPayload => ({
    type: "GOAL_FOR",
    scorer: ref(n, ctx),
    assists: /\bunassisted\b/.test(joined) ? [] : assists.map((a) => ref(a, ctx)),
    ...(said ? { strength: said } : {}),
  });
  const goalAgainst = (n?: number): EventPayload => ({
    type: "GOAL_AGAINST",
    ...(n !== undefined ? { oppNumber: n } : {}),
    ...(said ? { strength: flip(said) } : {}),
  });

  if (side === "us") return scorer !== undefined ? goalFor(scorer) : unresolved(clause, "Who scored?");
  if (side === "them") return goalAgainst(scorer);
  return unresolved(clause, "Our goal or theirs?", scorer !== undefined ? [goalFor(scorer), goalAgainst(scorer)] : [goalAgainst()]);
}

// ---- penalties ------------------------------------------------------------

function penalty(words: string[], joined: string, clause: string, ctx: ParseContext): EventPayload {
  const infraction = INFRACTION_WORDS.find(([re]) => re.test(joined))?.[1] ?? "other";

  let minutes = infraction === "misconduct" ? 10 : /\bdouble minor\b/.test(joined) ? 4 : /\bmajor\b/.test(joined) ? 5 : 2;
  const nums = numbersIn(words);
  const playerNums: number[] = [];
  for (const n of nums) {
    const next = words[n.at + 1];
    const isMinutes = next === "minute" || next === "minutes" || next === "min" || (next === "for" && [2, 4, 5, 10].includes(n.value));
    if (isMinutes) minutes = n.value;
    else playerNums.push(n.value);
  }
  const num = playerNums[0];
  const side = firstSide(words);

  const us = (n: number): EventPayload => ({ type: "PENALTY_US", player: ref(n, ctx), infraction, minutes });
  const them = (n: number): EventPayload => ({ type: "PENALTY_THEM", oppNumber: n, infraction, minutes });

  if (side === "us") return num !== undefined ? us(num) : unresolved(clause, "Who took the penalty?");
  if (side === "them") return num !== undefined ? them(num) : unresolved(clause, "Their player's number?");
  return unresolved(clause, "Whose penalty?", num !== undefined ? [us(num), them(num)] : []);
}

// ---- strength and goalie --------------------------------------------------

const STRENGTH_FILLER = new Set(["we", "we're", "were", "are", "on", "now", "back", "to", "go", "going", "it", "it's", "its", "at", "strength", "they", "they're", "theyre", "their", "them", "have", "has", "got", "playing"]);

function strengthChange(words: string[], mentionsThem: boolean): EventPayload | null {
  if (words.length > 5) return null;
  const rest = words.filter((w) => !STRENGTH_FILLER.has(w));
  const fiveOnFive = rest.join(" ") === "5 on 5" || rest.join(" ") === "4 on 4" || rest.join(" ") === "3 on 3";
  let strength: Strength | null = fiveOnFive ? "EV" : rest.length !== 1 ? null : rest[0] === "even" ? "EV" : rest[0] === "pp" ? "PP" : rest[0] === "pk" || rest[0] === "shorthanded" ? "PK" : null;
  if (!strength) return null;
  // "They're on the power play" means we're short-handed.
  if (mentionsThem) strength = strength === "PP" ? "PK" : strength === "PK" ? "PP" : "EV";
  return { type: "STRENGTH", strength };
}

function goalieChange(words: string[], joined: string, clause: string, ctx: ParseContext): EventPayload | null {
  if (/\b(pull(ed|ing)?( the)? goalie|goalie (is )?(pulled|out)|empty net|extra (attacker|skater))\b/.test(joined)) {
    return { type: "LINE_CHANGE", goalie: null };
  }
  if (/\b(goalie (is )?(back|in)|back in( the)? net)\b/.test(joined)) {
    return ctx.lineup?.goalie ? { type: "LINE_CHANGE", goalie: ctx.lineup.goalie } : unresolved(clause, "Which goalie?");
  }
  if (!/\b(goalie|goaltender|goalkeeper)\b/.test(joined)) return null;
  const n = numbersIn(words)[0]?.value;
  if (n === undefined) return null;
  const player = ctx.roster.find((p) => p.number === n);
  return player ? { type: "LINE_CHANGE", goalie: player.playerId } : unresolved(clause, `#${n} isn't on the roster. Which goalie?`);
}

// ---- periods --------------------------------------------------------------

function periodEvent(words: string[], joined: string, clause: string, ctx: ParseContext): EventPayload | null {
  if (/\bshootout\b/.test(joined)) {
    if (/\b(won|win|wins|we won)\b/.test(joined) && !/\b(they won|they win)\b/.test(joined)) return { type: "SHOOTOUT", result: "won" };
    if (/\b(lost|lose|loses|they won|they win)\b/.test(joined)) return { type: "SHOOTOUT", result: "lost" };
    return unresolved(clause, "Did we win the shootout?");
  }

  const named = namedPeriod(words);
  const ending = /\b(end|ended|ends|over|done|intermission|finished)\b/.test(joined);
  const starting = /\b(start|started|starting|begin|beginning|puck drop)\b/.test(joined) || (named !== null && words.length <= 3 && !ending);
  if (!ending && !starting) return null;
  if (!/\b(period|first|second|third|1st|2nd|3rd|overtime|ot|intermission)\b/.test(joined)) return null;

  if (ending) {
    if (ctx.period === null || ctx.intermission) return unresolved(clause, "The period has already ended.");
    return { type: "PERIOD_END", period: ctx.period };
  }
  const next: Period | null = ctx.period === 1 ? 2 : ctx.period === 2 ? 3 : ctx.period === 3 ? "OT" : null;
  const target = named ?? next;
  if (!ctx.intermission || target === null || target !== next) return unresolved(clause, "Which period is starting?");
  return { type: "PERIOD_START", period: target };
}

function namedPeriod(words: string[]): Period | null {
  for (const w of words) {
    if (w === "overtime" || w === "ot") return "OT";
    if (w === "first" || w === "1st") return 1;
    if (w === "second" || w === "2nd") return 2;
    if (w === "third" || w === "3rd") return 3;
  }
  const i = words.indexOf("period");
  const n = words[i + 1];
  if (i >= 0 && (n === "1" || n === "2" || n === "3")) return Number(n) as Period;
  return null;
}

// ---- helpers --------------------------------------------------------------

function numbersIn(words: string[]): { value: number; at: number }[] {
  return words.flatMap((w, at) => (/^\d{1,2}$/.test(w) ? [{ value: Number(w), at }] : []));
}

/** The first us/them word decides: "we scored on them" is ours, "they scored on us" is theirs. */
function firstSide(words: string[]): "us" | "them" | null {
  for (const w of words) {
    if (US.has(w)) return "us";
    if (THEM.has(w)) return "them";
  }
  return null;
}

/** Goals also read "against us" / "goal against" as theirs and "goal for" as ours. */
function goalSide(words: string[]): "us" | "them" | null {
  const at = words.indexOf("against");
  if (at >= 0) {
    const next = words[at + 1];
    if (next && US.has(next)) return "them";
    if (next && THEM.has(next)) return "us";
  }
  return firstSide(words) ?? (at >= 0 ? "them" : words.includes("for") ? "us" : null);
}

function ref(n: number, ctx: ParseContext): PlayerRef {
  const p = ctx.roster.find((r) => r.number === n);
  return p ? { playerId: p.playerId } : { unknownNumber: n };
}

function unresolved(rawText: string, question: string, candidates: EventPayload[] = []): EventPayload {
  return { type: "UNRESOLVED", rawText, question, candidates };
}
