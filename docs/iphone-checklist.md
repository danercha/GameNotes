# iPhone checklist

Things the automated tests can't cover. Run through these after a significant update, on the real phone, from the installed Home Screen app.

- [ ] **Install:** open https://danercha.github.io/GameNotes/ in Safari → Share → Add to Home Screen → open Bench from the Home Screen (not Safari).
- [ ] **Offline:** Airplane Mode on, close Bench fully, reopen it from the Home Screen; it opens and a goal can be logged.
- [ ] **Screen stays on** during a live game (or the Auto-Lock tip appears).
- [ ] **Backup:** Backup → Back up now → the Share sheet offers Save to Files; the file appears in Files / iCloud Drive.
- [ ] **Version:** Backup screen shows the expected "App version" after an update.
- [ ] **Update prompt:** after a new version is published, "Update ready" appears on the home screen only when no game is live.
- [ ] **Layout:** every in-game button is reachable one-handed; nothing is hidden behind the keyboard or the undo card.

Voice (milestone 2):
- [x] Dictation works offline at the rink (Wi-Fi and cellular off). Passed 2026-12-17.
- [ ] The Tap and talk box, Log button and undo card are visible above the open keyboard.
- [ ] The keyboard stays open across Log taps and line-chip taps (2-tap flow: mic, Log).
- [ ] Tapping Log right after speaking still captures the whole sentence.
- [ ] After a game, copy any phrases that logged wrong into `src/parser/phrases.json` → `live` (see docs/voice-phrases.md).
