import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { normalizeTileUrl, validateHttpUrl, urlOrigin, safeHref } from "../src/lib/url.ts";
import { imageCandidates, resolveIcon, iconUrl } from "../src/lib/icons.ts";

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
