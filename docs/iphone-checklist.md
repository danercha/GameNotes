# iPhone checklist

Things the automated tests can't cover. Run through these after a significant update, on the real phone, from the installed Home Screen app.

- [ ] **Install:** open https://danercha.github.io/GameNotes/ in Safari → Share → Add to Home Screen → open Bench from the Home Screen (not Safari).
- [ ] **Offline:** Airplane Mode on, close Bench fully, reopen it from the Home Screen; it opens and a goal can be logged.
- [ ] **Screen stays on** during a live game (or the Auto-Lock tip appears).
- [ ] **Backup:** Backup → Back up now → the Share sheet offers Save to Files; the file appears in Files / iCloud Drive.
- [ ] **Version:** Backup screen shows the expected "App version" after an update.
- [ ] **Update prompt:** after a new version is published, "Update ready" appears on the home screen only when no game is live.
- [ ] **Layout:** every in-game button is reachable one-handed; nothing is hidden behind the keyboard or the undo card.

Voice (milestone 2, after the rink dictation test):
- [ ] Dictation works offline at the rink (Wi-Fi and cellular off).
- [ ] The keyboard stays open across Log taps and line-chip taps (2-tap flow).
- [ ] Tapping Log right after speaking still captures the whole sentence.
