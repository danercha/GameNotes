const WEEK = 7 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

/**
 * "Back up now?" on opening the app (D22): only with no game live, only if data changed
 * since the last backup, only if that backup is over 7 days old (or never made), at most once a day.
 */
export function shouldRemindBackup(o: {
  now: number;
  gameLive: boolean;
  lastWriteAt?: number;
  lastBackupAt?: number;
  lastRemindedAt?: number;
}): boolean {
  if (o.gameLive || o.lastWriteAt === undefined) return false;
  if (o.lastBackupAt !== undefined && o.lastWriteAt <= o.lastBackupAt) return false;
  if (o.lastBackupAt !== undefined && o.now - o.lastBackupAt <= WEEK) return false;
  if (o.lastRemindedAt !== undefined && o.now - o.lastRemindedAt < DAY) return false;
  return true;
}
