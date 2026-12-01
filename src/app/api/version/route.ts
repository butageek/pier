import { NextResponse } from "next/server";
import { guardRoute } from "@/lib/api";
import { getVersionInfo } from "@/lib/version";

export const dynamic = "force-dynamic";

/**
 * GET /api/version            — running build version + cached latest GitHub release check (1h TTL)
 * GET /api/version?refresh=1  — force a fresh check against GitHub Releases
 */
export const GET = (req: Request) => guardRoute(() => pierVersion(req));

async function pierVersion(req: Request) {
  const { searchParams } = new URL(req.url);
  const refresh = searchParams.get("refresh") === "1" || searchParams.get("refresh") === "true";
  const info = await getVersionInfo(refresh);
  return NextResponse.json(info);
}
