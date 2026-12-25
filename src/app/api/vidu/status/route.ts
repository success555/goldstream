import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import {
  getConfiguredViduKeys,
  hasAnyViduApiKey,
  resolveViduBaseHost,
} from "@/lib/vidu-key-pool";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn) {
    return NextResponse.json({
      service: "goldstream-vidu-proxy",
      ok: true,
    });
  }

  const hasServerKey = hasAnyViduApiKey();
  const host = resolveViduBaseHost() || DEFAULT_VIDU_HOST;

  return NextResponse.json({
    service: "goldstream-vidu-proxy",
    has_server_key: hasServerKey,
    configured_key_count: ctx.isAdmin ? getConfiguredViduKeys().length : undefined,
    default_host: ctx.isAdmin ? host : undefined,
    mode: hasServerKey ? "live_ready" : "demo_default",
  });
}
