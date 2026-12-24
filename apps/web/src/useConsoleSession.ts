import { useEffect, useState } from "react";
import { createPlayerFeeds, listenForPhoneInput, type SessionStatus } from "./phoneInput";

export function useConsoleSession() {
  const [feeds] = useState(createPlayerFeeds);
  const [status, setStatus] = useState<SessionStatus>({
    code: null, players: [], error: null, connection: "connecting",
  });
  useEffect(() => {
    const controller = new AbortController();
    // StrictMode tears down its probe effect before this microtask runs.
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        listenForPhoneInput(controller.signal, feeds, setStatus);
      }
    });
    return () => controller.abort();
  }, [feeds]);
  return { ...status, feeds };
}

export type ConsoleSession = ReturnType<typeof useConsoleSession>;
