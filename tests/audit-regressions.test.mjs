import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import Database from "better-sqlite3";
import { normalizeTileUrl, validateHttpUrl, urlOrigin, safeHref } from "../src/lib/url.ts";
import { imageCandidates, resolveIcon, iconUrl } from "../src/lib/icons.ts";
import { reconcileTilesInDb } from "../src/lib/reconcile.ts";
import { compareSemver, isNewerVersion } from "../src/lib/version.ts";

test("normalizeTileUrl allows safe web/mail URLs and blocks dangerous schemes", () => {
  assert.equal(normalizeTileUrl("https://git.example.com"), "https://git.example.com");
  assert.equal(normalizeTileUrl("http://192.168.1.10:8096"), "http://192.168.1.10:8096");
  assert.equal(normalizeTileUrl("192.168.1.10:8096"), "http://192.168.1.10:8096");
  assert.equal(normalizeTileUrl("localhost:3000"), "http://localhost:3000");
  assert.equal(normalizeTileUrl("git.example.com"), "http://git.example.com");
  assert.equal(normalizeTileUrl("mailto:admin@example.com"), "mailto:admin@example.com");

  assert.equal(normalizeTileUrl(""), null);
  assert.equal(normalizeTileUrl("   "), null);
  assert.equal(normalizeTileUrl("javascript:alert(1)"), null);
  assert.equal(normalizeTileUrl("javascript://%0aalert(1)"), null);
  assert.equal(normalizeTileUrl("JaVaScRiPt:alert(1)"), null);
  assert.equal(normalizeTileUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(normalizeTileUrl("vbscript:msgbox(1)"), null);
  assert.equal(normalizeTileUrl("file:///etc/passwd"), null);
  assert.equal(normalizeTileUrl("ftp://files.local/share"), null);
  assert.equal(normalizeTileUrl("http://"), null);
});

test("validateHttpUrl & urlOrigin validate device endpoints strictly", () => {
  assert.equal(validateHttpUrl("http://192.168.1.10:8080"), "http://192.168.1.10:8080");
  assert.equal(validateHttpUrl("https://pve.lan:8006/"), "https://pve.lan:8006/");
  assert.equal(validateHttpUrl("HTTP://10.0.0.1:8080"), "HTTP://10.0.0.1:8080");

  assert.equal(validateHttpUrl("ftp://192.168.1.10:8080"), null);
  assert.equal(validateHttpUrl("http://"), null);
  assert.equal(validateHttpUrl("192.168.1.10:8080"), null);

  assert.equal(urlOrigin("http://192.168.1.10:8080"), urlOrigin("http://192.168.1.10:8080/"));
  assert.notEqual(urlOrigin("http://192.168.1.10:8080"), urlOrigin("http://192.168.1.11:8080"));
  assert.notEqual(urlOrigin("http://192.168.1.10:8080"), urlOrigin("https://192.168.1.10:8080"));
});

test("safeHref guards rendered links", () => {
  assert.equal(safeHref("https://example.com"), "https://example.com");
  assert.equal(safeHref("http://10.0.0.5:3000"), "http://10.0.0.5:3000");
  assert.equal(safeHref("mailto:ops@example.com"), "mailto:ops@example.com");
  assert.equal(safeHref("javascript:alert(1)"), undefined);
  assert.equal(safeHref("data:text/html,hi"), undefined);
  assert.equal(safeHref(null), undefined);
});

test("imageCandidates handles official images, org/repo, registries, ports, and digests", () => {
  assert.deepEqual(imageCandidates("nginx:latest"), ["nginx"]);
  assert.deepEqual(imageCandidates("redis"), ["redis"]);
  assert.deepEqual(imageCandidates("library/postgres:16"), ["postgres"]);
  assert.deepEqual(imageCandidates("linuxserver/jellyfin:latest"), ["jellyfin", "linuxserver-jellyfin"]);
  assert.deepEqual(imageCandidates("ghcr.io/butageek/pier:latest"), ["pier", "butageek-pier"]);
  assert.deepEqual(imageCandidates("localhost:5000/myorg/grafana:10.0"), ["grafana", "myorg-grafana"]);
  assert.deepEqual(
    imageCandidates("registry.example.com:5000/team/sonarr@sha256:abcdef123456"),
    ["sonarr", "team-sonarr"]
  );
});

test("resolveIcon respects candidate priority order and built-in pier icon", async () => {
  const first = await resolveIcon(["jellyfin", "plex"]);
  assert.equal(first?.slug, "jellyfin");

  const pier = await resolveIcon(["pier", "grafana"]);
  assert.equal(pier?.slug, "pier");
  assert.equal(pier?.url, "/pier.png");
  assert.equal(iconUrl("pier"), "/pier.png");
});

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

test("pier-agent enforces header-only auth and GET/HEAD methods", async () => {
  const port = await freePort();
  const proc = spawn(process.execPath, ["agent/index.mjs"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      PIER_KEY: "test-secret-key",
      DOCKER_SOCKET: "/nonexistent/docker.sock",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("agent startup timeout")), 5000);
      proc.stdout.on("data", (d) => {
        if (String(d).includes("listening")) {
          clearTimeout(timer);
          resolve();
        }
      });
      proc.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`agent exited early with ${code}`));
      });
    });

    const base = `http://127.0.0.1:${port}`;

    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);

    // Query-string key must no longer authenticate
    const qsAuth = await fetch(`${base}/info?key=test-secret-key`);
    assert.equal(qsAuth.status, 401);

    // Header auth succeeds
    const ok = await fetch(`${base}/info`, { headers: { "x-pier-key": "test-secret-key" } });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.docker, null);

    // Non-GET/HEAD methods are rejected
    const post = await fetch(`${base}/info`, {
      method: "POST",
      headers: { "x-pier-key": "test-secret-key" },
    });
    assert.equal(post.status, 405);
  } finally {
    proc.kill("SIGTERM");
  }
});

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      host TEXT NOT NULL
    );
    CREATE TABLE tiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      group_name TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '',
      device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
      container_id TEXT,
      container_image TEXT NOT NULL DEFAULT '',
      container_state TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX idx_tiles_device_endpoint
      ON tiles(device_id, container_id, url)
      WHERE device_id IS NOT NULL AND container_id IS NOT NULL;
  `);
  db.prepare("INSERT INTO devices (id, name, host) VALUES (1, 'Synology', '192.168.8.21')").run();
  return db;
}

test("reconcileTilesInDb preserves hidden state & customizations across container redeploys and scheme flips", () => {
  const db = createTestDb();
  try {
    // Initial scan discovers pier, pier-agent, and multi-port syncthing
    const first = reconcileTilesInDb(db, 1, "Synology", [
      { containerId: "cid-pier-v1", url: "http://192.168.8.21:3000", title: "pier", icon: "pier", image: "ghcr.io/butageek/pier:0.6.0", state: "running" },
      { containerId: "cid-agent-v1", url: "http://192.168.8.21:8280", title: "pier-agent", icon: "", image: "ghcr.io/butageek/pier-agent:0.6.0", state: "running" },
      { containerId: "cid-sync-v1", url: "https://192.168.8.21:8384", title: "syncthing:8384", icon: "syncthing", image: "syncthing/syncthing", state: "running" },
      { containerId: "cid-sync-v1", url: "https://192.168.8.21:22000", title: "syncthing:22000", icon: "syncthing", image: "syncthing/syncthing", state: "running" },
      { containerId: "cid-gone-v1", url: "http://192.168.8.21:9999", title: "temp", icon: "", image: "nginx", state: "running" },
    ]);
    assert.deepEqual({ created: first.created, updated: first.updated, removed: first.removed }, { created: 5, updated: 0, removed: 0 });

    // User hides pier, pier-agent, and syncthing:22000, and customizes syncthing:8384
    db.prepare("UPDATE tiles SET hidden = 1 WHERE url IN ('http://192.168.8.21:3000', 'http://192.168.8.21:8280', 'https://192.168.8.21:22000')").run();
    db.prepare("UPDATE tiles SET title = 'My Sync', icon = 'upload:custom.png', description = 'Files', sort_order = 5 WHERE url = 'https://192.168.8.21:8384'").run();

    const beforeIds = new Map(
      db.prepare("SELECT id, url FROM tiles").all().map((r) => [r.url, r.id])
    );

    // Redeploy: containers get brand-new container_ids; syncthing:8384 flips scheme transiently; temp container removed
    const second = reconcileTilesInDb(db, 1, "Synology", [
      { containerId: "cid-pier-v2", url: "http://192.168.8.21:3000", title: "pier", icon: "pier", image: "ghcr.io/butageek/pier:0.6.1", state: "running" },
      { containerId: "cid-agent-v2", url: "http://192.168.8.21:8280", title: "pier-agent", icon: "", image: "ghcr.io/butageek/pier-agent:0.6.1", state: "running" },
      { containerId: "cid-sync-v2", url: "http://192.168.8.21:8384", title: "syncthing:8384", icon: "syncthing", image: "syncthing/syncthing:2", state: "running" },
      { containerId: "cid-sync-v2", url: "https://192.168.8.21:22000", title: "syncthing:22000", icon: "syncthing", image: "syncthing/syncthing:2", state: "running" },
    ]);
    assert.deepEqual({ created: second.created, updated: second.updated, removed: second.removed }, { created: 0, updated: 4, removed: 1 });

    const rows = db.prepare("SELECT id, title, url, icon, description, sort_order, hidden, container_id, container_image FROM tiles ORDER BY id").all();
    assert.equal(rows.length, 4);

    const pierRow = rows.find((r) => r.url === "http://192.168.8.21:3000");
    assert.equal(pierRow.id, beforeIds.get("http://192.168.8.21:3000"));
    assert.equal(pierRow.hidden, 1);
    assert.equal(pierRow.container_id, "cid-pier-v2");
    assert.equal(pierRow.container_image, "ghcr.io/butageek/pier:0.6.1");

    const agentRow = rows.find((r) => r.url === "http://192.168.8.21:8280");
    assert.equal(agentRow.id, beforeIds.get("http://192.168.8.21:8280"));
    assert.equal(agentRow.hidden, 1);
    assert.equal(agentRow.container_id, "cid-agent-v2");

    const syncUi = rows.find((r) => r.url === "http://192.168.8.21:8384");
    assert.equal(syncUi.id, beforeIds.get("https://192.168.8.21:8384"));
    assert.equal(syncUi.hidden, 0);
    assert.equal(syncUi.title, "My Sync");
    assert.equal(syncUi.icon, "upload:custom.png");
    assert.equal(syncUi.description, "Files");
    assert.equal(syncUi.sort_order, 5);
    assert.equal(syncUi.container_id, "cid-sync-v2");

    const syncData = rows.find((r) => r.url === "https://192.168.8.21:22000");
    assert.equal(syncData.id, beforeIds.get("https://192.168.8.21:22000"));
    assert.equal(syncData.hidden, 1);
    assert.equal(syncData.container_id, "cid-sync-v2");
  } finally {
    db.close();
  }
});

test("compareSemver and isNewerVersion handle v-prefixes, multi-digit segments, and prereleases", () => {
  assert.equal(compareSemver("0.6.2", "0.6.2"), 0);
  assert.equal(compareSemver("v0.6.2", "0.6.2"), 0);
  assert.equal(compareSemver("0.6.3", "0.6.2"), 1);
  assert.equal(compareSemver("0.6.10", "0.6.2"), 1);
  assert.equal(compareSemver("0.7.0", "0.6.99"), 1);
  assert.equal(compareSemver("1.0.0", "0.9.9"), 1);
  assert.equal(compareSemver("0.6.2", "0.6.3"), -1);
  assert.equal(compareSemver("0.6.3", "0.6.3-rc.1"), 1);
  assert.equal(compareSemver("0.6.3-rc.1", "0.6.3"), -1);

  assert.equal(isNewerVersion("0.6.2", "0.6.3"), true);
  assert.equal(isNewerVersion("0.6.2", "v0.7.0"), true);
  assert.equal(isNewerVersion("0.6.2", "0.6.2"), false);
  assert.equal(isNewerVersion("0.6.2", "0.6.1"), false);
  assert.equal(isNewerVersion("0.6.2", null), false);
});
