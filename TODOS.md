# TODOS

## Game tracking

### Shots on goal counter

**What:** Tap counters for shots for and against, with totals per period.

**Why:** A common bench stat that the design doc left out of v1 ("add later as a tap counter if wanted").

**Context:** Add a `SHOT` event type (`{ side: us | them }`) to the engine so shots are replayed like every other event, plus two tap buttons on the in-game screen and per-period totals in the box score. Build after milestone 3 (history + scouting). Approved in /plan-eng-review D25 (2026-12-16).

**Effort:** S
**Priority:** P3
**Depends on:** Milestone 1 event model (engine + store)

### Hands-free logging (Siri / AirPods)

**What:** Find a way to log events by voice without touching the phone (for example through Siri and AirPods) that writes into the installed Home Screen app's data.

**Why:** Truly eyes-free logging is the most ambitious version of the app (the design doc's Approach C).

**Context:** The original design (a Siri Shortcut opening the app's URL with the spoken text) does not work: a URL opened from Shortcuts lands in Safari, whose storage is separate from the installed Home Screen app (WebKit bug 181849). A different path is needed, for example a Shortcut that appends spoken text to a note or file the app imports on next open. Research after the voice parser (milestone 2) works. Approved in /plan-eng-review D26 (2026-12-16).

**Effort:** M
**Priority:** P4
**Depends on:** Milestone 2 voice parser

## Completed
