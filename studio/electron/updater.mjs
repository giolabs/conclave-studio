import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { autoUpdater } from "electron";

const RELEASES = "https://github.com/giolabs/conclave-studio/releases/";
const CHANNEL = RELEASES + "latest/download/electron-stable.json";
const MAX_METADATA = 512 * 1024;
const MAX_ARCHIVE = 512 * 1024 * 1024;
const CHECK_INTERVAL = 24 * 60 * 60 * 1000;
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

// Squirrel can emit a late error after the stage operation timed out.
autoUpdater.on("error", () => {});


function compare(a, b) {
  const av = a.split(".").map(Number);
  const bv = b.split(".").map(Number);
  return av[0] - bv[0] || av[1] - bv[1] || av[2] - bv[2];
}

export function parseManifest(raw, releases = RELEASES) {
  const data = JSON.parse(raw);
  if (!data || data.channel !== "electron-stable" || data.schema !== 1 ||
      typeof data.version !== "string" || !VERSION.test(data.version) ||
      typeof data.minimum !== "string" || !VERSION.test(data.minimum) ||
      compare(data.minimum, data.version) > 0 || typeof data.notes !== "string" ||
      typeof data.published !== "string" || !Number.isFinite(Date.parse(data.published))) {
    throw new Error("Invalid Electron update manifest.");
  }
  const archive = data.archive;
  const expected = `${releases}download/v${data.version}/Conclave-Studio-Electron-${data.version}-universal.zip`;
  if (!archive || archive.url !== expected || typeof archive.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(archive.sha256) ||
      !Number.isSafeInteger(archive.size) || archive.size <= 0 || archive.size > MAX_ARCHIVE) {
    throw new Error("Invalid Electron update archive.");
  }
  return data;
}

async function readMetadata(url, fetcher, signal) {
  const response = await fetcher(url, { signal });
  if (!response.ok || !response.body) throw new Error(`Could not read the Electron update channel (${response.status}).`);
  const buffers = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > MAX_METADATA) throw new Error("Electron update metadata is too large.");
    buffers.push(part);
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(buffers));
}

async function download(archive, path, fetcher, report) {
  const response = await fetcher(archive.url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (!response.ok || !response.body) throw new Error(`Could not download the Electron update (${response.status}).`);
  const hash = createHash("sha256");
  let size = 0;
  const measure = new Transform({
    transform(chunk, _encoding, done) {
      size += chunk.length;
      if (size > archive.size) return done(new Error("The update download is larger than its signed size."));
      hash.update(chunk);
      report("download", size, archive.size);
      done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), measure, createWriteStream(path, { flags: "wx", mode: 0o600 }));
  if (size !== archive.size || hash.digest("hex") !== archive.sha256) {
    throw new Error("The downloaded update does not match the signed manifest.");
  }
}

// Squirrel stages the local, verified ZIP and validates its macOS code signature.
export async function stageMacUpdate(path, release) {
  const token = `/${randomUUID()}`;
  let zip;
  const server = createServer((request, response) => {
    if (request.method !== "GET") return response.writeHead(405).end();
    if (request.url === token) {
      return response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
        url: zip, name: release.version, notes: release.notes, pub_date: release.published,
      }));
    }
    if (request.url !== `${token}/archive.zip`) return response.writeHead(404).end();
    response.writeHead(200, { "Content-Type": "application/zip", "Content-Length": release.archive.size });
    const file = createReadStream(path);
    file.on("error", (error) => response.destroy(error));
    response.on("close", () => file.destroy());
    file.pipe(response);
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const feed = `http://127.0.0.1:${server.address().port}${token}`;
    zip = `${feed}/archive.zip`;
    await new Promise((resolve, reject) => {
      const downloaded = () => finish(resolve);
      const unavailable = () => finish(reject, new Error("macOS did not stage the verified update."));
      const failed = (error) => finish(reject, error);
      const timeout = setTimeout(() => failed(new Error("macOS timed out staging the update.")), 180_000);
      function finish(callback, value) {
        clearTimeout(timeout);
        autoUpdater.removeListener("update-downloaded", downloaded);
        autoUpdater.removeListener("update-not-available", unavailable);
        autoUpdater.removeListener("error", failed);
        callback(value);
      }
      autoUpdater.once("update-downloaded", downloaded);
      autoUpdater.once("update-not-available", unavailable);
      autoUpdater.once("error", failed);
      try {
        autoUpdater.setFeedURL({ url: feed });
        autoUpdater.checkForUpdates();
      } catch (error) {
        failed(error);
      }
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

export function electronUpdates({
  enabled, backend, dataDir, publish, stage = stageMacUpdate,
  restart = () => autoUpdater.quitAndInstall(), fetcher = fetch,
  verify = (manifest, signature) => backend.request("host_verify_update", { manifest, signature }),
  channel = CHANNEL, releases = RELEASES,
}) {
  const cache = join(dataDir, "electron-stable.json");
  let current;
  let release;
  let lastCheck;
  let installing;
  let idle;
  let onQuit = false;
  let restarting = false;

  const info = () => release && compare(release.version, current) > 0 ? {
    version: release.version, current, notes: release.notes,
    date: Date.parse(release.published) / 1000,
    ...(compare(current, release.minimum) < 0 ? { minimum: release.minimum } : {}),
  } : null;

  async function trusted({ manifest, signature }) {
    if (typeof manifest !== "string" || typeof signature !== "string") throw new Error("Invalid signed update channel.");
    await verify(manifest, signature);
    return parseManifest(manifest, releases);
  }

  function check() {
    if (!enabled) return Promise.resolve(null);
    if (lastCheck) return lastCheck;
    lastCheck = (async () => {
      const signal = AbortSignal.timeout(7_000);
      const [manifest, signature] = await Promise.all([
        readMetadata(channel, fetcher, signal), readMetadata(`${channel}.sig`, fetcher, signal),
      ]);
      const next = await trusted({ manifest, signature });
      // An older response cannot roll back a minimum already accepted by this installation.
      if (release && (compare(next.version, release.version) < 0 || compare(next.minimum, release.minimum) < 0)) {
        throw new Error("The signed update channel moved backwards.");
      }
      const data = JSON.stringify({ manifest, signature });
      await mkdir(dataDir, { recursive: true });
      const temp = `${cache}.${randomUUID()}.tmp`;
      try {
        await writeFile(temp, data, { flag: "wx", mode: 0o600 });
        await rename(temp, cache);
      } finally {
        await rm(temp, { force: true });
      }
      release = next;
      const found = info();
      if (found) publish("update-available", found);
      return found;
    })().finally(() => { lastCheck = undefined; });
    return lastCheck;
  }

  function report(step, downloaded = 0, total = null) {
    publish("update-progress", { step, downloaded, total });
  }

  function install(stopBots) {
    if (!enabled || !info()) return Promise.reject(new Error("Check for an Electron update first."));
    if (installing) return installing;
    const selected = release;
    clearInterval(idle);
    idle = undefined;
    onQuit = false;
    installing = (async () => {
      const dir = await mkdtemp(join(tmpdir(), "conclave-update-"));
      const path = join(dir, "update.zip");
      try {
        await download(selected.archive, path, fetcher, report);
        if (compare(selected.version, release.minimum) < 0) throw new Error("A newer minimum version is required. Retry the update.");
        if (!stopBots && await backend.request("host_quit_message")) {
          throw new Error("Bots are still working. Wait for them or confirm stopping them.");
        }
        report("backup");
        await backend.request("host_update_backup");
        report("install", selected.archive.size, selected.archive.size);
        await stage(path, selected);
        if (compare(selected.version, release.minimum) < 0) throw new Error("A newer minimum version is required. Retry the update.");
        if (!stopBots && await backend.request("host_quit_message")) {
          throw new Error("Bots are still working. Wait for them or confirm stopping them.");
        }
        report("bots");
        await backend.close();
        report("restart");
        restarting = true;
        restart();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    })().catch((error) => {
      publish("update-failed", error.message);
      throw error;
    }).finally(() => { installing = undefined; });
    return installing;
  }

  async function load() {
    const status = await backend.request("update_status");
    current = status.current;
    if (!enabled) return;
    try {
      const data = await readFile(cache, "utf8");
      if (Buffer.byteLength(data) <= 3 * MAX_METADATA) release = await trusted(JSON.parse(data));
    } catch {
      // Missing or unverifiable cache cannot set a version policy.
    }
  }

  return {
    load,
    start() {
      if (!enabled) return () => {};
      const refresh = () => { void check().catch(() => {}); };
      refresh();
      const timer = setInterval(refresh, CHECK_INTERVAL);
      return () => { clearInterval(timer); clearInterval(idle); };
    },
    async status() {
      const status = await backend.request("update_status");
      return { ...status, enabled, available: info() };
    },
    check,
    install,
    whenIdle(value) {
      if (value && (!enabled || !info())) throw new Error("Check for an Electron update first.");
      clearInterval(idle);
      idle = undefined;
      if (!value) return;
      let busy = false;
      idle = setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
          if (!await backend.request("host_quit_message")) await install(false);
        } catch (error) {
          clearInterval(idle);
          publish("update-failed", error.message);
        } finally {
          busy = false;
        }
      }, 1200);
    },
    onQuit(value) {
      if (value && (!enabled || !info())) throw new Error("Check for an Electron update first.");
      onQuit = value;
    },
    get required() { return Boolean(info()?.minimum); },
    get wantsUpdateOnQuit() { return onQuit; },
    get restarting() { return restarting; },
  };
}
