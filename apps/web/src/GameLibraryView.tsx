import { useEffect, useRef, useState } from "react";
import "./GameLibraryView.css";
import { coverUrl as gameCoverUrl, gameTdbId } from "./gameCovers";

interface GameLibraryViewProps {
  onExit: () => void;
  onPlay: (file: File) => void | Promise<void>;
  // Optional cover images, keyed by the exact local filename.
  covers?: Readonly<Record<string, string>>;
}

// Chromium exposes these methods, but not all TypeScript DOM versions
// declare them. These types keep the component dependency-free.
type GameFolder = FileSystemDirectoryHandle & {
  values: () => AsyncIterableIterator<FileSystemHandle>;
  queryPermission: (options: { mode: "read" }) => Promise<PermissionState>;
  requestPermission: (options: { mode: "read" }) => Promise<PermissionState>;
};

type PickerWindow = {
  showDirectoryPicker?: (options: { mode: "read" }) => Promise<GameFolder>;
};

interface Game {
  name: string;
  title: string;
  handle: FileSystemFileHandle;
}

// Keep this list in sync with the formats supported by your Dolphin build.
const GAME_EXTENSION = /\.(wbfs|iso|rvz|gcm|wad|dol|elf)$/i;
const DB_NAME = "brii-game-library";
const STORE_NAME = "settings";
const FOLDER_KEY = "game-folder";

function openLibraryDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSavedFolder(): Promise<GameFolder | undefined> {
  const db = await openLibraryDB();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(FOLDER_KEY);
      request.onsuccess = () => resolve(request.result as GameFolder | undefined);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function saveFolder(folder: GameFolder): Promise<void> {
  const db = await openLibraryDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(folder, FOLDER_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function scanFolder(folder: GameFolder): Promise<Game[]> {
  const games: Game[] = [];

  // Only enumerate the selected folder, not the whole computer.
  for await (const entry of folder.values()) {
    if (entry.kind !== "file" || !GAME_EXTENSION.test(entry.name)) continue;

    games.push({
      name: entry.name,
      title: entry.name.replace(GAME_EXTENSION, ""),
      handle: entry as FileSystemFileHandle,
    });
  }

  return games.sort((a, b) => a.title.localeCompare(b.title));
}

async function ensurePermission(folder: GameFolder): Promise<boolean> {
  const options = { mode: "read" } as const;
  if ((await folder.queryPermission(options)) === "granted") return true;
  // This function is only invoked from a user action.
  return (await folder.requestPermission(options)) === "granted";
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "Folder moved or deleted. Link the folder again.";
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

function GameCard({
  game,
  coverUrl,
  busy,
  onPlay,
}: {
  game: Game;
  coverUrl?: string;
  busy: boolean;
  onPlay: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const [art, setArt] = useState<{ game: Game; url: string } | null>(null);
  const [loaded, setLoaded] = useState<string>();
  const url = coverUrl ?? (art?.game === game ? art.url : undefined);

  useEffect(() => {
    if (coverUrl || !card.current) return;
    let cancelled = false;
    // Only resolve visible cards. The browser HTTP cache honors GameTDB's
    // expiry and revalidation rules, including changes to cache policy.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void game.handle.getFile().then(gameTdbId).then(id => {
        const url = id && gameCoverUrl(id);
        if (!cancelled && url) setArt({ game, url });
      }).catch(() => { /* A missing file keeps the disc placeholder. */ });
    });
    observer.observe(card.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [game, coverUrl]);

  return (
    <article className="brii-game-card" ref={card}>
      <div className="brii-game-cover">
        {url && (
          <img
            key={url}
            src={url}
            alt={game.title + " cover"}
            referrerPolicy="no-referrer"
            style={{ display: loaded === url ? "block" : "none" }}
            onLoad={() => setLoaded(url)}
            onError={() => setLoaded(undefined)}
          />
        )}
        {(!url || loaded !== url) && <div className="brii-game-disc" aria-hidden="true" />}
      </div>

      <h2 className="brii-game-title" title={game.title}>
        {game.title}
      </h2>

      <button
        type="button"
        className="brii-game-play"
        onClick={onPlay}
        disabled={busy}
        aria-label={"Play " + game.title}
      >
        <span aria-hidden="true">▷</span> Play
      </button>
    </article>
  );
}

export default function GameLibraryView({
  onExit,
  onPlay,
  covers = {},
}: GameLibraryViewProps) {
  const [folder, setFolder] = useState<GameFolder | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [busy, setBusy] = useState(true);
  const [needsPermission, setNeedsPermission] = useState(false);
  const [error, setError] = useState("");

  // Restore the directory handle, not a copy of the game files.
  useEffect(() => {
    let cancelled = false;

    async function restore() {
      try {
        const savedFolder = await readSavedFolder();
        if (!savedFolder || cancelled) return;

        setFolder(savedFolder);
        const permission = await savedFolder.queryPermission({ mode: "read" });
        if (cancelled) return;

        if (permission === "granted") {
          const foundGames = await scanFolder(savedFolder);
          if (!cancelled) setGames(foundGames);
        } else {
          // Browsers may require a new user gesture to grant access.
          setNeedsPermission(true);
        }
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Couldn't restore the game library."));
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    }

    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  async function linkFolder() {
    if (busy) return;
    const picker = (window as unknown as PickerWindow).showDirectoryPicker;

    if (!picker) {
      setError("Folder access is unavailable. Try desktop Chrome or Edge.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const selected = await picker.call(window, { mode: "read" });
      const foundGames = await scanFolder(selected);

      setFolder(selected);
      setGames(foundGames);
      setNeedsPermission(false);

      try {
        await saveFolder(selected);
      } catch {
        setError("Folder linked, but Brii couldn't remember it for next time.");
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(errorMessage(err, "Couldn't open this folder."));
      }
    } finally {
      setBusy(false);
    }
  }

  async function refreshLibrary() {
    if (!folder || busy) return;
    setBusy(true);
    setError("");

    try {
      if (!(await ensurePermission(folder))) {
        setNeedsPermission(true);
        setGames([]);
        return;
      }

      setNeedsPermission(false);
      setGames(await scanFolder(folder));
    } catch (err) {
      setError(errorMessage(err, "Couldn't refresh the library. Try linking the folder again."));
      setGames([]);
    } finally {
      setBusy(false);
    }
  }

  async function playGame(game: Game) {
    if (busy || !folder) return;
    setBusy(true);
    setError("");

    try {
      if (!(await ensurePermission(folder))) {
        setNeedsPermission(true);
        setGames([]);
        return;
      }

      // getFile returns the same kind of File as a normal file input.
      // Nothing is uploaded to Go or copied into IndexedDB.
      const file = await game.handle.getFile();
      await onPlay(file);
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") {
        setGames(current => current.filter(entry => entry !== game));
        setError("Game moved or deleted. Refresh the library to find available games.");
      } else {
        setError(errorMessage(err, "Couldn't open the game. Refresh the library and try again."));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="brii-library">
      <header className="brii-library-header">
        <button type="button" className="brii-library-logo" onClick={onExit}>
          brii.
        </button>
        <nav className="brii-library-nav" aria-label="Current page">
          <button type="button" onClick={onExit}>Home</button>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Game library</span>
        </nav>
      </header>

      <main className="brii-library-main" aria-busy={busy}>
        <div className="brii-library-heading">
          <div>
            <h1>Game library</h1>
            <p>
              {busy ? "Loading library…" : needsPermission
                ? "Folder access required"
                : `${games.length} ${games.length === 1 ? "game" : "games"} · Local storage`}
            </p>
          </div>
          <button
            type="button"
            className="brii-library-link"
            onClick={() => void linkFolder()}
            disabled={busy}
          >
            <span aria-hidden="true">+</span> {folder ? "Change folder" : "Link folder"}
          </button>
        </div>

        {error && <p className="brii-library-error" role="alert">{error}</p>}

        {games.length > 0 && !needsPermission ? (
          <div className="brii-library-grid">
            {games.map((game) => (
              <GameCard
                key={game.name}
                game={game}
                coverUrl={covers[game.name]}
                busy={busy}
                onPlay={() => void playGame(game)}
              />
            ))}
          </div>
        ) : (
          <div className="brii-library-empty">
            <div className="brii-game-disc" aria-hidden="true" />
            <h2>{busy ? "Opening library…" : needsPermission
              ? "Reconnect your game folder"
              : folder ? "No compatible games found" : "Your games belong here"}</h2>
            <p>{needsPermission
              ? "Allow Brii to read your previously linked folder."
              : folder
                ? "Add .wbfs, .iso, .rvz, .gcm, .wad, .dol or .elf files to this folder and refresh."
                : "Link a folder on your computer to start playing."}</p>
            {!busy && (
              <button
                type="button"
                className="brii-library-link"
                onClick={() => void (folder ? refreshLibrary() : linkFolder())}
              >
                {needsPermission ? "Allow access" : folder ? "Refresh library" : "Link folder"}
              </button>
            )}
          </div>
        )}

        <footer className="brii-library-footer">
          <div className="brii-library-folder" title={folder?.name}>
            <span className="brii-library-folder-icon" aria-hidden="true" />
            <span>{folder?.name ?? "No folder linked"}</span>
          </div>
          <a href="https://www.gametdb.com/" target="_blank" rel="noreferrer"
            style={{ color: "inherit" }}>Covers by GameTDB</a>
          <button
            type="button"
            onClick={() => void refreshLibrary()}
            disabled={!folder || busy}
          >
            Refresh library
          </button>
        </footer>
      </main>
    </div>
  );
}
