import "./ControllersView.css";

interface ControllersViewProps {
  onExit: () => void;
  error?: string | null;
  sessionCode?: string | null;
  connectedPlayers?: readonly number[];
}

const PLAYER_SLOTS = [1, 2, 3, 4] as const;

export default function ControllersView({
  onExit,
  error,
  sessionCode = null,
  connectedPlayers = [],
}: ControllersViewProps) {
  const players = new Set(
    connectedPlayers.filter((player) =>
      PLAYER_SLOTS.some((slot) => slot === player),
    ),
  );

  const digits = sessionCode?.replace(/\s/g, "") ?? "";
  const hasCode = /^\d{6}$/.test(digits);
  const formattedCode = hasCode
    ? digits.slice(0, 3) + " " + digits.slice(3)
    : "— — —  — — —";

  return (
    <div className="controllers-page">
      <div className="controllers-shell">
        <header className="controllers-header">
          <button
            type="button"
            className="controllers-back"
            onClick={onExit}
          >
            <span aria-hidden="true">←</span>
            Home
          </button>

          <div className="controllers-logo" aria-label="Brii">
            brii.
          </div>
        </header>

        <main className="controllers-main">
          <h1 className="controllers-title">Controllers</h1>

          <section
            className="controllers-pairing-card"
            aria-label="Controller pairing"
          >
            <p className="controllers-pairing-instruction">
              {hasCode ? "Enter this code in the Brii iPhone app" : error ?? "Connecting to Brii…"}
            </p>

            <div
              className={
                "controllers-session-code" +
                (hasCode ? "" : " controllers-session-code--pending")
              }
              role="status"
              aria-live="polite"
            >
              {formattedCode}
            </div>

            <p className="controllers-pairing-note">
              {hasCode
                ? "Use the same code for up to four phones."
                : error ? "Retrying automatically…" : "Waiting for a session code"}
            </p>
          </section>

          <section className="controllers-players" aria-label="Players">
            <div className="controllers-players-header">
              <h2>Players</h2>
              <span className="controllers-count" role="status">
                {players.size} of {PLAYER_SLOTS.length} connected
              </span>
            </div>

            <div className="controllers-player-grid">
              {PLAYER_SLOTS.map((player) => {
                const isConnected = players.has(player);

                return (
                  <article
                    key={player}
                    className={
                      "controllers-player-card" +
                      (isConnected ? " controllers-player-card--connected" : "")
                    }
                    aria-label={
                      "Player " + player + ": " +
                      (isConnected ? "Connected" : "Empty")
                    }
                  >
                    <span
                      className="controllers-phone-icon"
                      aria-hidden="true"
                    />

                    <span className="controllers-player-name">
                      P{player}
                    </span>

                    <span className="controllers-player-status">
                      {isConnected ? "Connected" : "Empty"}
                    </span>
                  </article>
                );
              })}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
