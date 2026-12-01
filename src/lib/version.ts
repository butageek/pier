import fs from "node:fs";
import path from "node:path";

const GITHUB_LATEST_RELEASE_URL = "https://api.github.com/repos/butageek/pier/releases/latest";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const ERROR_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const TIMEOUT_MS = 6_000;

export type VersionInfo = {
  /** Currently running Pier version from package.json (e.g. "0.6.2"). */
  version: string;
  /** Latest published release version without leading "v" (null if unknown). */
  latest: string | null;
  /** True when `latest` is strictly newer than `version`. */
  updateAvailable: boolean;
  /** GitHub release page URL when available. */
  releaseUrl: string | null;
  /** ISO timestamp of when the latest release was published. */
  publishedAt: string | null;
  /** Epoch ms of when GitHub was last checked. */
  checkedAt: number | null;
  /** Non-fatal error note when the remote check failed. */
  error?: string;
};

type RemoteCheck = {
  latest: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  checkedAt: number;
  error?: string;
};

const globalForVersion = globalThis as unknown as {
  pierLocalVersion?: string;
  pierLatestReleaseCache?: RemoteCheck;
  pierLatestReleaseInflight?: Promise<RemoteCheck>;
};

/** Parse a semver string (optional leading "v") into numeric [major, minor, patch] + prerelease flag. */
function parseSemver(raw: string): { parts: [number, number, number]; prerelease: string } | null {
  const cleaned = raw.trim().replace(/^v/i, "");
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!match) return null;
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? "",
  };
}

/**
 * Compare two semver strings.
 * Returns 1 if a > b, -1 if a < b, 0 if equal (or either is unparseable).
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.parts[i] !== pb.parts[i]) return pa.parts[i] > pb.parts[i] ? 1 : -1;
  }
  // Stable release > prerelease of the same major.minor.patch
  if (pa.prerelease && !pb.prerelease) return -1;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

export function isNewerVersion(current: string, latest: string | null | undefined): boolean {
  if (!latest) return false;
  return compareSemver(latest, current) > 0;
}

export function getInstalledVersion(): string {
  if (!globalForVersion.pierLocalVersion) {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as {
      version?: string;
    };
    globalForVersion.pierLocalVersion = pkg.version ?? "unknown";
  }
  return globalForVersion.pierLocalVersion;
}

async function fetchLatestRelease(): Promise<RemoteCheck> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  const checkedAt = Date.now();
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_URL, {
      signal: ac.signal,
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": `pier-dashboard/${getInstalledVersion()}`,
      },
    });
    if (!res.ok) {
      return {
        latest: null,
        releaseUrl: null,
        publishedAt: null,
        checkedAt,
        error: res.status === 403 ? "GitHub API rate limit reached" : `GitHub returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      published_at?: string;
    };
    const tag = (data.tag_name ?? "").trim();
    const latest = tag ? tag.replace(/^v/i, "") : null;
    return {
      latest,
      releaseUrl: data.html_url ?? (tag ? `https://github.com/butageek/pier/releases/tag/${tag}` : null),
      publishedAt: data.published_at ?? null,
      checkedAt,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      latest: null,
      releaseUrl: null,
      publishedAt: null,
      checkedAt,
      error: isAbort ? "Update check timed out" : "Could not reach GitHub",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function checkLatestCached(forceRefresh: boolean): Promise<RemoteCheck> {
  const cached = globalForVersion.pierLatestReleaseCache;
  const ttl = cached?.error ? ERROR_CACHE_TTL_MS : CACHE_TTL_MS;
  if (!forceRefresh && cached && Date.now() - cached.checkedAt < ttl) {
    return cached;
  }

  if (globalForVersion.pierLatestReleaseInflight) {
    return globalForVersion.pierLatestReleaseInflight;
  }

  const p = fetchLatestRelease()
    .then((result) => {
      // Cache successful checks for the full TTL; if a forced refresh fails but
      // we had a valid cached release, keep returning the fresh error so the user
      // sees why the manual check failed without poisoning good data forever.
      if (!result.error || !cached?.latest) {
        globalForVersion.pierLatestReleaseCache = result;
      }
      return result;
    })
    .finally(() => {
      globalForVersion.pierLatestReleaseInflight = undefined;
    });

  globalForVersion.pierLatestReleaseInflight = p;
  return p;
}

export async function getVersionInfo(forceRefresh = false): Promise<VersionInfo> {
  const version = getInstalledVersion();
  const remote = await checkLatestCached(forceRefresh);
  return {
    version,
    latest: remote.latest,
    updateAvailable: isNewerVersion(version, remote.latest),
    releaseUrl: remote.releaseUrl,
    publishedAt: remote.publishedAt,
    checkedAt: remote.checkedAt,
    ...(remote.error ? { error: remote.error } : {}),
  };
}
