import HomeBox from "./components/HomeBox";
import "./App.css";
import GameLibraryView from "./GameLibraryView";
import EmulatorView from "./components/EmulatorView";
import { useState } from "react";
import MotionDebug from "./components/MotionDebug";
import ControllersView from "./ControllersView";
import { useConsoleSession } from "./useConsoleSession";

function App() {
  const session = useConsoleSession();
  const [controllers, setControllers] = useState(false);
  const [library, setLibrary] = useState(() => new URLSearchParams(location.search).has("library"));
  const [game, setGame] = useState<File | null>(null);

  if (new URLSearchParams(window.location.search).has("motion-debug")) return <MotionDebug session={session} />;

  if (controllers) {
    return <ControllersView onExit={() => setControllers(false)}
      sessionCode={session.code} connectedPlayers={session.players} error={session.error} />;
  }
  if (game) {
    return <EmulatorView session={session} file={game} onExit={() => setGame(null)} />;
  }

  function showLibrary(open: boolean) {
    const url = new URL(location.href);
    if (open) url.searchParams.set("library", "");
    else url.searchParams.delete("library");
    history.replaceState(history.state, "", url);
    setLibrary(open);
  }

  if (library) {
    return <GameLibraryView onExit={() => showLibrary(false)} onPlay={setGame} />;
  }

  return (
    <div className="console">
      <header className="console-header">
        <div className="logo">brii.</div>
        <span className="nav-label">Home</span>
      </header>

      <main className="console-main">
        <h1>Your console</h1>

        <div className="home-grid">
          <HomeBox
            title="Game library"
            description="Browse local games"
            variant="library"
            onClick={() => showLibrary(true)}
          />
          <HomeBox title="Controllers" variant="controllers" onClick={() => setControllers(true)} />
          <HomeBox title="Settings" variant="settings" />
        </div>
      </main>
    </div>
  );
}

export default App;
