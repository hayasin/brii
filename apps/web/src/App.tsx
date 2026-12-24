import HomeBox from "./components/HomeBox";
import "./App.css";
import FileUploader from "./components/FileUploader";
import EmulatorView from "./components/EmulatorView";
import { useState } from "react";
import MotionDebug from "./components/MotionDebug";

function App() {

  const [game, setGame] = useState<File | null>(null);


  if (new URLSearchParams(window.location.search).has("motion-debug")) return <MotionDebug />;

  if (game) {
  return <EmulatorView file={game} onExit={() => setGame(null)}/>;
  } 
  
  else
  {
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

          <HomeBox title="Controllers" variant="controllers" />
          <HomeBox title="Settings" variant="settings" />
        </div>
      </main>
    </div>
  );
}
}

export default App;
