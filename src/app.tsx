import { useState } from "preact/hooks";
import { replay } from "./engine/replay";
import { store } from "./store";
import { BackupScreen } from "./ui/backup-screen";
import { GameScreen } from "./ui/game";
import { Home } from "./ui/home";
import { useLive, useRoute } from "./ui/hooks";
import { InstallGuide, ReadOnlyBanner } from "./ui/install-gate";
import { NewGame, Pregame } from "./ui/pregame";
import { Roster } from "./ui/roster";
import { UpdatePrompt } from "./ui/update-prompt";

export function App() {
  const route = useRoute();
  const [readOnly, setReadOnly] = useState(false);

  // Updates are held while any game is live (D17).
  const gameLive = useLive(async () => {
    for (const g of await store.listGames()) {
      if (replay(await store.listEvents(g.gameId)).status === "live") return true;
    }
    return false;
  }, []);

  if (!store.writable && !readOnly) return <InstallGuide onReadOnly={() => setReadOnly(true)} />;

  return (
    <>
      {!store.writable && <ReadOnlyBanner />}
      {route.name === "home" && <Home />}
      {route.name === "roster" && <Roster />}
      {route.name === "new-game" && <NewGame />}
      {route.name === "pregame" && <Pregame gameId={route.gameId} />}
      {route.name === "game" && <GameScreen gameId={route.gameId} />}
      {route.name === "backup" && <BackupScreen />}
      <UpdatePrompt gameLive={gameLive ?? true} />
    </>
  );
}
