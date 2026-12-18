import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

interface ProxyRequestBody {
  method: "GET" | "POST" | "WSS";
  path: string;
  body?: Record<string, unknown>;
  demoMode?: boolean;
  customToken?: string;
  customHost?: string;
}

const ALLOWED_PATHS = ["/live/v1/streams", "/live/v1/lives/", "/live/s_editing/"];

function isValidAllowedPath(path: string): boolean {
  if (!path.startsWith("/") || path.includes("..")) return false;
  return ALLOWED_PATHS.some((prefix) => path.startsWith(prefix));
}

function buildDemoResponse(
  method: string,
  path: string,
  body?: Record<string, unknown>
): Record<string, unknown> {
  const idSuffix = Math.random().toString(36).slice(2, 10);
  const nowIso = new Date().toISOString();

  if (method === "WSS") {
    const payload = body?.payload as { conn_init?: unknown } | undefined;
    if (payload?.conn_init) {
      return {
        simulated: true,
        type: 2,
        seq_id: (body?.seq_id as number | undefined) ?? 1,
        payload: {
          conn_init_ack: {
            success: true,
          },
        },
        server_time: nowIso,
      };
    }

    return {
      simulated: true,
      transport: "wss_handshake",
      success: true,
      path,
      echoed_payload: body ?? {},
      server_time: nowIso,
    };
  }

  if (path.startsWith("/live/v1/streams")) {
    const liveId = `live_edit_${idSuffix}`;
    const secret = `cs_edit_${idSuffix}`;
    return {
      simulated: true,
      live: {
        id: liveId,
        status: "waiting",
        model: body?.model ?? "vidu-s3",
        resolution: body?.resolution ?? "720p",
      },
      rtc: {
        provider: "managed_rtc",
        app_id: "app_vidu_managed_rtc",
        channel_id: `ch_${liveId}`,
        user_id: `user_${idSuffix}`,
        render_uid: `render_${idSuffix}`,
        token: `rtc_tok_${idSuffix}`,
      },
      client_secret: secret,
      conn_id: `conn_${idSuffix}`,
      ws_url: `wss://api.vidu.com/live/s_editing/realtime/${liveId}/stream?conn_id=conn_${idSuffix}&client_secret=${secret}`,
      created_at: nowIso,
    };
  }

  if (path.startsWith("/live/v1/lives/")) {
    const liveId = path.split("/").pop() || `live_${idSuffix}`;
    return {
      simulated: true,
      id: liveId,
      status: "running",
      model: "vidu-s3",
      duration_seconds: 142,
      resolution: "720p",
      billing: {
        credits_used: 3.55,
        unit: "credits",
      },
      queried_at: nowIso,
    };
  }

  return {
    simulated: true,
    ok: true,
    path,
    received: body ?? {},
    timestamp: nowIso,
  };
}

export async function POST(req: NextRequest) {
  let payload: ProxyRequestBody;
  try {
    payload = (await req.json()) as ProxyRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const method = payload.method;
  const path = (payload.path || "").trim();

  if (!isValidAllowedPath(path)) {
    return NextResponse.json(
      { error: "Path must target a valid Vidu S3-Editing endpoint." },
      { status: 400 }
    );
  }

  const serverToken = process.env.VIDU_API_KEY?.trim();
  const activeToken = payload.customToken?.trim() || serverToken;
  const useDemo = payload.demoMode || !activeToken || method === "WSS";

  if (useDemo) {
    return NextResponse.json({
      mode: "demo",
      status: 200,
      latency_ms: 42,
      upstream_url: `${DEFAULT_VIDU_HOST}${path}`,
      data: buildDemoResponse(method, path, payload.body),
    });
  }

  let baseHost = DEFAULT_VIDU_HOST;
  const candidateHost = payload.customHost?.trim() || process.env.VIDU_API_HOST?.trim();
  if (candidateHost) {
    try {
      const parsed = new URL(candidateHost);
      if (parsed.protocol === "https:") {
        baseHost = parsed.origin;
      }
    } catch {
      return NextResponse.json({ error: "Invalid customHost URL." }, { status: 400 });
    }
  }

  const targetUrl = `${baseHost}${path}`;
  const startedAt = Date.now();

  try {
    const upstreamRes = await fetch(targetUrl, {
      method: method === "GET" ? "GET" : "POST",
      headers: {
        Authorization: `Token ${activeToken}`,
        "Content-Type": "application/json",
      },
      body: method === "GET" ? undefined : JSON.stringify(payload.body ?? {}),
    });

    const latencyMs = Date.now() - startedAt;
    const rawText = await upstreamRes.text();
    let parsedData: unknown = rawText;
    try {
      parsedData = JSON.parse(rawText);
    } catch {
      // Keep text response when upstream does not return JSON
    }

    return NextResponse.json({
      mode: "live",
      status: upstreamRes.status,
      latency_ms: latencyMs,
      upstream_url: targetUrl,
      data: parsedData,
    });
  } catch (err) {
    return NextResponse.json(
      {
        mode: "live",
        status: 502,
        upstream_url: targetUrl,
        error: err instanceof Error ? err.message : "Upstream request failed",
      },
      { status: 502 }
    );
  }
}
