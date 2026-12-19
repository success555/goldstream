import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn) {
    return NextResponse.json({
      service: "goldstream-vidu-proxy",
      ok: true,
    });
  }

  const hasServerKey = Boolean(process.env.VIDU_API_KEY?.trim());
  const host = process.env.VIDU_API_HOST?.trim() || DEFAULT_VIDU_HOST;

  return NextResponse.json({
    service: "goldstream-vidu-proxy",
    has_server_key: hasServerKey,
    default_host: ctx.isAdmin ? host : undefined,
    mode: hasServerKey ? "live_ready" : "demo_default",
  });
}
