import { NextResponse } from "next/server";
import { guardRoute } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getDeviceStatus } from "@/lib/device-status";
import type { Device } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = (_req: Request, ctx: { params: Promise<{ id: string }> }) =>
  guardRoute(() => deviceStatus(ctx));

async function deviceStatus(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const deviceId = Number(id);
  if (!Number.isInteger(deviceId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const device = getDb().prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device | undefined;
  if (!device) return NextResponse.json({ error: "Device not found" }, { status: 404 });

  const status = await getDeviceStatus(device);
  return NextResponse.json(status, { status: 200 });
}
