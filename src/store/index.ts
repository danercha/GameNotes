import { isInstalled } from "../platform";
import { BenchDB, Store } from "./db";

/** The app's one store. Writes are refused unless running from the Home Screen (D4). */
export const store = new Store(new BenchDB(), Date.now, isInstalled);
