import { readGameId } from "../../../emulator/src/game-profiles.js";

async function header(file: File, offset: number, size: number) {
  const bytes = await file.slice(offset, offset + size).arrayBuffer();
  if (bytes.byteLength !== size) throw new Error("Incomplete header");
  return new DataView(bytes);
}

// Dolphin's VolumeWAD and TMDReader::GetGameTDBID use the lower four
// bytes of a channel title ID, without the two-byte publisher suffix.
async function channelId(file: File, wad: DataView) {
  if (wad.getUint32(0) !== 32 || wad.getUint16(4) !== 0x4973) return null;
  const aligned = (at: number) => Math.ceil(wad.getUint32(at) / 64) * 64;
  const tmd = aligned(0) + aligned(8) + aligned(16);
  const size = wad.getUint32(20);
  if (size < 0x1e4 || tmd + size > file.size) return null;
  const title = await header(file, tmd + 0x18c, 8);
  if (title.getUint32(0) !== 0x00010001) return null;
  const id = String.fromCharCode(...new Uint8Array(title.buffer, 4));
  return /^[A-Z0-9]{4}$/.test(id) ? id : null;
}

export async function gameTdbId(file: File): Promise<string | null> {
  if (!/\.(iso|gcm|rvz|wbfs|wad)$/i.test(file.name)) return null;
  try {
    const first = await header(file, 0, 32);
    if (/\.wad$/i.test(file.name)) return await channelId(file, first);

    let offset = 0;
    if (first.getUint32(0) === 0x57424653) { // WBFS first occupied slot
      const shift = first.getUint8(8);
      if (shift < 9 || shift > 16 || !first.getUint8(12)) return null;
      offset = 2 ** shift;
    } else if (first.getUint32(0) === 0x52565a01) { // RVZ disc header copy
      offset = 0x58;
    }
    const disc = offset ? await header(file, offset, 32) : first;
    // Reject arbitrary ASCII prefixes before sending anything to GameTDB.
    if (disc.getUint32(24) !== 0x5d1c9ea3 && disc.getUint32(28) !== 0xc2339f3d) return null;
    return await readGameId(new Blob([disc.buffer]));
  } catch {
    return null;
  }
}

export function coverUrl(id: string) {
  if (!/^[A-Z0-9]{4}(?:[A-Z0-9]{2})?$/.test(id)) return null;
  const regions: Record<string, string> = {
    E: "US", J: "JA", K: "KO", Q: "KO", T: "KO", W: "ZH", C: "ZH",
    D: "DE", F: "FR", I: "IT", S: "ES", H: "NL", R: "RU", U: "AU",
  };
  return `https://art.gametdb.com/wii/cover/${regions[id[3]] ?? "EN"}/${id}.png`;
}
