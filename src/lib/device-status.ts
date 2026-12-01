import { agentContainers, agentContainerStats, agentStats, AgentError } from "./agent";
import { proxmoxLiveStatus } from "./proxmox";
import type { Device, DeviceStatus } from "./types";

/**
 * Live device status cache (15s TTL) with in-flight request deduplication.
 * Kept on globalThis so it survives dev hot-reloads and can be invalidated
 * when a device is edited or deleted.
 */
const CACHE_TTL_MS = 15_000;

type Entry = { at: number; status: DeviceStatus };

const globalForStatus = globalThis as unknown as {
  pierDeviceStatusCache?: Map<number, Entry>;
  pierDeviceStatusInflight?: Map<number, Promise<DeviceStatus>>;
};
const cache = (globalForStatus.pierDeviceStatusCache ??= new Map());
const inflight = (globalForStatus.pierDeviceStatusInflight ??= new Map());

export function invalidateDeviceStatus(deviceId: number): void {
  cache.delete(deviceId);
}

export async function getDeviceStatus(device: Device): Promise<DeviceStatus> {
  const hit = cache.get(device.id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { ...hit.status, source: "cache" };
  }

  const running = inflight.get(device.id);
  if (running) return running;

  const work = (async (): Promise<DeviceStatus> => {
    try {
      const status: DeviceStatus =
        device.type === "proxmox"
          ? await proxmoxLiveStatus(device)
          : await dockerLiveStatus(device);
      cache.set(device.id, { at: Date.now(), status });
      return status;
    } catch (err) {
      return {
        online: false,
        error: err instanceof AgentError || err instanceof Error ? err.message : "Status check failed",
        source: "agent",
        cpuPct: null,
        memBytes: null,
        memLimitBytes: null,
        memPct: null,
        loadAvg: null,
        uptimeSec: null,
        runningContainers: null,
      };
    }
  })().finally(() => {
    inflight.delete(device.id);
  });

  inflight.set(device.id, work);
  return work;
}

async function dockerLiveStatus(device: Device): Promise<DeviceStatus> {
  const [s, containers, cStats] = await Promise.all([
    agentStats(device),
    agentContainers(device),
    // Per-container usage is new — older agents 404 and the popup shows "—".
    agentContainerStats(device).catch(() => ({ docker: false, stats: [] })),
  ]);
  const byId = new Map(cStats.stats.map((x) => [x.id, x]));
  const runningCount = containers.filter((c) => c.state === "running").length;
  return {
    online: true,
    source: "agent",
    cpuPct: s.cpuPct,
    memBytes: s.memBytes,
    memLimitBytes: s.memTotalBytes,
    memPct: s.memTotalBytes ? pct(s.memBytes / s.memTotalBytes) : null,
    loadAvg: s.loadAvg,
    uptimeSec: s.uptimeSec,
    runningContainers: runningCount,
    // For the card popup: running first, then alphabetical.
    containers: containers
      .map((c) => {
        const st = byId.get(c.id);
        return {
          id: c.id,
          name: c.name,
          image: c.image,
          state: c.state,
          cpuPct: st?.cpuPct ?? null,
          memPct: st && st.memBytes != null && st.memLimitBytes ? pct(st.memBytes / st.memLimitBytes) : null,
        };
      })
      .sort(
        (a, b) =>
          Number(b.state === "running") - Number(a.state === "running") ||
          a.name.localeCompare(b.name)
      ),
  };
}

function pct(v: number): number {
  return Math.round(Math.min(Math.max(v, 0), 1) * 1000) / 10;
}
