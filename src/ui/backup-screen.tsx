import { useState } from "preact/hooks";
import { store } from "../store";
import { backupFileName, exportAll, parseBackup, restoreAll, summarize, type Backup, type BackupSummary } from "../store/backup";
import { ErrorLine, Header, useAction } from "./common";
import { useLive } from "./hooks";

/** Saves through the iOS Share sheet (Save to Files / iCloud); falls back to a download. */
async function shareJson(data: Backup, name: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([JSON.stringify(data)], name, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      throw e;
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}

export function BackupScreen() {
  const lastBackupAt = useLive(() => store.getMeta("lastBackupAt"), []);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState<{ backup: Backup; file: BackupSummary; phone: BackupSummary } | null>(null);
  const [safety, setSafety] = useState<Backup | null>(null);
  const { run, busy, error } = useAction();

  const backUp = () =>
    run(async () => {
      const result = await shareJson(await exportAll(store), backupFileName());
      if (result === "cancelled") return setStatus("Backup cancelled.");
      await store.setMeta("lastBackupAt", Date.now());
      setStatus(result === "shared" ? "Backup saved." : "Backup downloaded.");
    });

  const choose = (file: File | undefined) =>
    file &&
    run(async () => {
      const backup = parseBackup(await file.text());
      setPending({ backup, file: summarize(backup), phone: summarize(await exportAll(store)) });
    });

  const restore = () =>
    pending &&
    run(async () => {
      setSafety(await restoreAll(store, pending.backup));
      setPending(null);
      setStatus("Restored.");
    });

  const fmt = (s: BackupSummary) => `${s.games} games, ${s.players} players${s.latestGameDate ? `, latest ${s.latestGameDate}` : ""}`;

  return (
    <main>
      <Header title="Backup" back="#/" />
      <p class="muted">
        {lastBackupAt ? `Last backup: ${new Date(Number(lastBackupAt)).toLocaleString()}` : "No backup yet."}
      </p>
      <button disabled={busy} onClick={backUp}>Back up now</button>
      <p class="muted">Saves one file with every game, your roster and notes. Choose “Save to Files” (iCloud Drive keeps it safe if you lose the phone).</p>

      <h2>Restore</h2>
      <p class="muted">Replaces everything on this phone with a backup file. A safety copy of what's here now is kept first.</p>
      <input type="file" accept="application/json,.json" disabled={!store.writable || busy} onChange={(e) => choose(e.currentTarget.files?.[0])} />

      {pending && (
        <div class="card notice">
          <p><b>Backup file:</b> {fmt(pending.file)}</p>
          <p><b>On this phone:</b> {fmt(pending.phone)}</p>
          <div class="row">
            <button disabled={busy} onClick={restore}>Replace with backup</button>
            <button class="secondary" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {safety && (
        <div class="card notice">
          <p>Safety copy of the old data is kept on this phone.</p>
          <button class="secondary" onClick={() => run(() => shareJson(safety, `bench-before-restore-${new Date().toISOString().slice(0, 10)}.json`))}>
            Save safety copy
          </button>
        </div>
      )}

      {status && <p>{status}</p>}
      <ErrorLine error={error} />
      <p class="muted">App version {import.meta.env.VITE_BUILD_ID?.slice(0, 7) ?? "dev"}</p>
    </main>
  );
}
