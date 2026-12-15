import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const [version, minimum, distribution, notesFile, repository] = process.argv.slice(2);
const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
if (![version, minimum].every((value) => stable.test(value)) || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
  throw new Error("Expected a stable release version, minimum version and GitHub repository.");
}
const numbers = (value) => value.split(".").reduce((number, part) => number * 1_000_000_000n + BigInt(part), 0n);
if (numbers(minimum) > numbers(version)) throw new Error("Electron minimum version is above the release version.");

const archive = join(distribution, `Conclave-Studio-Electron-${version}-universal.zip`);
const hash = createHash("sha256");
for await (const bytes of createReadStream(archive)) hash.update(bytes);
const manifest = {
  schema: 1, channel: "electron-stable", version, minimum, published: new Date().toISOString(),
  notes: await readFile(notesFile, "utf8"),
  archive: {
    url: `https://github.com/${repository}/releases/download/v${version}/${basename(archive)}`,
    sha256: hash.digest("hex"),
    size: (await stat(archive)).size,
  },
};
await writeFile(join(distribution, "electron-stable.json"), JSON.stringify(manifest) + "\n");
