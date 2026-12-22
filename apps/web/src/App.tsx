import HomeBox from "./components/HomeBox";
import "./App.css";

function App() {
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
            description="Choose a game to play"
            variant="library"
          />
          <HomeBox
            title="Controllers"
            variant="controllers"
          />
          <HomeBox
            title="Settings"
            variant="settings"
          />
        </div>
      </main>
    </div>
  );
}

export default App;