import { NextResponse } from "next/server";
import { guardRoute } from "@/lib/api";
import { getDb } from "@/lib/db";
import { AgentError, testAgent } from "@/lib/agent";
import { invalidateDeviceStatus } from "@/lib/device-status";
import { testProxmox } from "@/lib/proxmox";
import { gcUploadIcon } from "@/lib/uploads";
import { urlOrigin, validateHttpUrl } from "@/lib/url";
import type { Device } from "@/lib/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = (req: Request, ctx: Ctx) => guardRoute(() => updateDevice(req, ctx));
export const DELETE = (_req: Request, ctx: Ctx) => guardRoute(() => deleteDevice(ctx));

async function updateDevice(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const deviceId = Number(id);
  if (!Number.isInteger(deviceId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const db = getDb();
  const device = db.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device | undefined;
  if (!device) return NextResponse.json({ error: "Device not found" }, { status: 404 });

  const name = "name" in body ? String(body.name ?? "").trim() : device.name;
  const host = "host" in body ? String(body.host ?? "").trim() : device.host;
  const rawAgentUrl = "agent_url" in body ? String(body.agent_url ?? "").trim() : device.agent_url;
  // Blank/omitted key means "keep the current one" (keys are never sent to the browser).
  const providedKey = "agent_key" in body ? String(body.agent_key ?? "").trim() : "";
  const agentKey = providedKey || device.agent_key;
  if (!name || !host || !rawAgentUrl || !agentKey) {
    return NextResponse.json({ error: "Name, host and agent URL are required" }, { status: 400 });
  }
  const agentUrl = validateHttpUrl(rawAgentUrl);
  if (!agentUrl) {
    return NextResponse.json({ error: "Agent URL must be a valid http:// or https:// URL" }, { status: 400 });
  }

  // Never send a previously stored secret to a different server origin —
  // otherwise changing agent_url without re-entering the key would exfiltrate it.
  const prevOrigin = urlOrigin(device.agent_url);
  const nextOrigin = urlOrigin(agentUrl);
  const originChanged = prevOrigin !== nextOrigin || (!prevOrigin && agentUrl !== device.agent_url);
  if (originChanged && !providedKey) {
    return NextResponse.json(
      { error: "Re-enter the access key or API token when changing the server URL" },
      { status: 400 }
    );
  }

  if (device.type === "proxmox" && (!agentKey.includes("@") || !agentKey.includes("="))) {
    return NextResponse.json(
      { error: 'API token must look like "user@pam!token=uuid" — create one in PVE under Datacenter → Permissions → API Tokens' },
      { status: 400 }
    );
  }

  // If the connection details changed, verify the endpoint answers before saving.
  if (agentUrl !== device.agent_url || agentKey !== device.agent_key) {
    try {
      if (device.type === "proxmox") await testProxmox(agentUrl, agentKey);
      else await testAgent(agentUrl, agentKey);
    } catch (err) {
      const message = err instanceof AgentError ? err.message : "Connection test failed";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  db.prepare("UPDATE devices SET name = ?, host = ?, agent_url = ?, agent_key = ? WHERE id = ?").run(
    name,
    host,
    agentUrl,
    agentKey,
    deviceId
  );
  invalidateDeviceStatus(deviceId);
  const updated = db.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device;
  const { agent_key, ...safe } = updated;
  void agent_key;
  return NextResponse.json({ device: safe });
}

async function deleteDevice(ctx: Ctx) {
  const { id } = await ctx.params;
  const deviceId = Number(id);
  if (!Number.isInteger(deviceId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const db = getDb();
  const iconsToGc = (
    db.prepare("SELECT icon FROM tiles WHERE device_id = ? AND icon != ''").all(deviceId) as { icon: string }[]
  ).map((r) => r.icon);

  const changes = db.transaction(() => {
    // Cascades to the device's auto-discovered tiles.
    db.prepare("DELETE FROM tiles WHERE device_id = ?").run(deviceId);
    return db.prepare("DELETE FROM devices WHERE id = ?").run(deviceId).changes;
  })();

  if (changes === 0) return NextResponse.json({ error: "Device not found" }, { status: 404 });
  invalidateDeviceStatus(deviceId);
  for (const icon of iconsToGc) gcUploadIcon(icon);
  return NextResponse.json({ ok: true });
}
