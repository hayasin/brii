declare module "*/emulator/src/game-profiles.js" {
  export function readGameId(file: Blob): Promise<string | null>;
}
