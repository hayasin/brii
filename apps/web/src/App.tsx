import HomeBox from "./components/HomeBox";
import "./App.css";
import FileUploader from "./components/FileUploader";
import EmulatorView from "./components/EmulatorView";
import { useState } from "react";
import MotionDebug from "./components/MotionDebug";
import ControllersView from "./ControllersView";
import { useConsoleSession } from "./useConsoleSession";

function App() {
  const session = useConsoleSession();
  const [controllers, setControllers] = useState(false);
  const [game, setGame] = useState<File | null>(null);

  if (new URLSearchParams(window.location.search).has("motion-debug")) return <MotionDebug session={session} />;

  if (controllers) {
    return <ControllersView onExit={() => setControllers(false)}
      sessionCode={session.code} connectedPlayers={session.players} error={session.error} />;
  }
  if (game) {
    return <EmulatorView session={session} file={game} onExit={() => setGame(null)} />;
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
          <FileUploader onFileSelected={(file) => setGame(file)}>
            <HomeBox
              title="Game library"
              description="Insert a disk to play"
              variant="library"
            />
          </FileUploader>

          <HomeBox title="Controllers" variant="controllers" onClick={() => setControllers(true)} />
          <HomeBox title="Settings" variant="settings" />
        </div>
      </main>
    </div>
  );
}

export default App;
