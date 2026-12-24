import assert from "node:assert/strict";
import test from "node:test";
import { coverUrl, gameTdbId } from "../src/gameCovers.ts";

test("disc formats use small header slices even at nonstandard sector sizes", async () => {
  for (const [ext, offset] of [["ISO", 0], ["gcm", 0], ["rvz", 88], ["wbfs", 4096]]) {
    const bytes = Buffer.alloc(offset + 32);
    if (ext === "rvz") bytes.write("RVZ\x01");
    if (ext === "wbfs") {
      bytes.write("WBFS");
      bytes[8] = 12;
      bytes[12] = 1;
    }
    const gc = ext === "gcm";
    bytes.write(gc ? "GALE01" : "RMCP01", offset);
    bytes.writeUInt32BE(gc ? 0xc2339f3d : 0x5d1c9ea3, offset + (gc ? 28 : 24));
    const reads = [];
    const id = await gameTdbId({
      name: "unrelated." + ext,
      slice(start, end) {
        reads.push(end - start);
        return new Blob([bytes.subarray(start, end)]);
      },
    });
    assert.equal(id, gc ? "GALE01" : "RMCP01");
    assert.deepEqual(reads, offset ? [32, 32] : [32]);
  }
});

test("WAD channel uses aligned TMD title ID without publisher", async () => {
  const bytes = Buffer.alloc(256 + 484);
  bytes.writeUInt32BE(32);
  bytes.write("Is", 4);
  bytes.writeUInt32BE(65, 8);
  bytes.writeUInt32BE(48, 16);
  bytes.writeUInt32BE(484, 20);
  bytes.writeUInt32BE(0x10001, 256 + 0x18c);
  bytes.write("WABC", 256 + 0x190);
  assert.equal(await gameTdbId(new File([bytes], "channel.wad")), "WABC");
  bytes.writeUInt32BE(1, 256 + 0x18c);
  assert.equal(await gameTdbId(new File([bytes], "system.wad")), null);
});

test("invalid files, executables and untrusted IDs cannot trigger cover requests", async () => {
  for (const ext of ["elf", "dol", "rvz", "iso", "wad", "wbfs"]) {
    assert.equal(await gameTdbId(new File(["RMCE01", new Uint8Array(32)], "RMCE01." + ext)), null);
  }
  assert.equal(await gameTdbId(new File(["WBFS"], "broken.wbfs")), null);
  assert.equal(coverUrl("../ABC"), null);
});

test("regional cover paths", () => {
  for (const [id, region] of [["RMCE01","US"], ["RMCP01","EN"], ["RMCJ01","JA"], ["RMCK01","KO"], ["WABF","FR"]]) {
    assert.equal(coverUrl(id), `https://art.gametdb.com/wii/cover/${region}/${id}.png`);
  }
});
