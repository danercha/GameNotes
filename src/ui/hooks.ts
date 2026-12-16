import { liveQuery } from "dexie";
import { useEffect, useState } from "preact/hooks";

/** Re-runs `query` whenever the data it read changes, so every screen stays current. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setValue, error: (e) => console.error(e) });
    return () => sub.unsubscribe();
  }, deps);
  return value;
}

export type Route =
  | { name: "home" }
  | { name: "roster" }
  | { name: "new-game" }
  | { name: "pregame"; gameId: string }
  | { name: "game"; gameId: string }
  | { name: "backup" };

export function parseRoute(hash: string): Route {
  const [, name, id] = hash.replace(/^#/, "").split("/");
  if ((name === "pregame" || name === "game") && id) return { name, gameId: id };
  if (name === "roster" || name === "new-game" || name === "backup") return { name };
  return { name: "home" };
}

export function href(r: Route): string {
  return "gameId" in r ? `#/${r.name}/${r.gameId}` : r.name === "home" ? "#/" : `#/${r.name}`;
}

export function go(r: Route) {
  location.hash = href(r);
}

/** The current screen, kept in the URL so reopening the app returns to a live game. */
export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    addEventListener("hashchange", on);
    // Catch a navigation that happened before this listener was attached.
    on();
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** Re-renders every `ms` while active (shift timers). */
export function useTick(ms: number, active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, active]);
  return now;
}
