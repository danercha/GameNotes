# What to say

Tap the **Tap and talk** box, tap the keyboard mic, speak, then tap **Log**. Every tap button still works as before; use whichever is quicker.

| To log | Say something like |
|---|---|
| Our goal | "We scored 17 assist 9 and 4" · "Goal for 17 from 9" · "Power play goal 9 from 17" · "Goal 22 unassisted" |
| Their goal | "They scored" · "Their 22 scored" · "Goal against" |
| Our penalty | "Penalty us 8 tripping" · "Our 19 high sticking double minor" |
| Their penalty | "Their 8 tripping" · "Penalty them 12 hooking" · "Two for interference on their 7" |
| Line change | "L2 D1" · "Second line" · "PP one" · "PK two" |
| Strength | "Back to even" · "We're on the power play" · "They're on the power play" |
| Goalie | "Pull the goalie" · "Empty net" · "Goalie back" · "Goalie 30" |
| Periods | "End of the first" · "Start of the second" · "Overtime" · "Shootout won" |
| Scouting note | "Scout …" (anything after it is kept as said) · or start with "Their …" / "They …" |
| Our note | "Note …" |

- Say **us / we / our** or **them / they / their**. Without it, the app asks (in **Needs review**) instead of guessing.
- A number that isn't on the roster is saved as **#23?**. Tap **Fix #23** to say who it was, or add them.
- If something about the other team logged as an event, tap **It's a note** on the card.
- Anything the app doesn't recognise is saved as a note, never lost.

## Making it better

After a game, add each phrase that logged wrong to `src/parser/phrases.json` under `"live"`, with what it should have logged. The tests require at least 85% of real phrases to read correctly (D9); real phrases are added before the parser is changed, so the score stays honest.
