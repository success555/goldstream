import { NextResponse } from "next/server";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

export async function GET() {
  const hasServerKey = Boolean(process.env.VIDU_API_KEY?.trim());
  const host = process.env.VIDU_API_HOST?.trim() || DEFAULT_VIDU_HOST;

  return NextResponse.json({
    service: "goldstream-vidu-proxy",
    has_server_key: hasServerKey,
    default_host: host,
    mode: hasServerKey ? "live_ready" : "demo_default",
  });
}
