// Shown when the app is opened in a Safari tab (D4). A tab keeps separate storage from the
// installed app, and Safari may delete it, so nothing can be logged here.
export function InstallGuide({ onReadOnly }: { onReadOnly: () => void }) {
  return (
    <main class="install">
      <h1>Add Bench to your Home Screen</h1>
      <p>Games are only saved in the installed app. In Safari:</p>
      <ol>
        <li>Tap the <b>Share</b> button (square with an arrow).</li>
        <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>Open <b>Bench</b> from your Home Screen.</li>
      </ol>
      <p class="muted">Data entered in a Safari tab would be kept apart from the installed app and could be deleted by iOS, so logging is turned off here.</p>
      <button class="secondary" onClick={onReadOnly}>Look around (read-only)</button>
    </main>
  );
}

export function ReadOnlyBanner() {
  return <div class="readonly">Read-only in Safari — add Bench to your Home Screen to log games.</div>;
}
