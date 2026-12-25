import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import {
  generateObsAccessKey,
  getObsSessionShared,
  setObsSessionShared,
} from "@/lib/obs-session-store";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import { safePublicErrorMessage } from "@/lib/log-redaction";
import { getGlobalStudioDefaults } from "@/lib/studio-defaults";
import {
  clearViduKeyExhausted,
  getConfiguredViduKeys,
  getOrderedViduCandidateKeys,
  getViduKeyByIndex,
  hasAnyViduApiKey,
  isViduKeyCreditOrQuotaError,
  markViduKeyExhausted,
  type ViduPoolKeyEntry,
} from "@/lib/vidu-key-pool";
import {
  ALLOWED_MODELS,
  ALLOWED_RESOLUTIONS,
  validateEnum,
  validateImagePayloadSizeAndMime,
  validateSafeText,
  validateSafeUrl,
} from "@/lib/validation";

interface ProxyRequestBody {
  method: "GET" | "POST" | "WSS";
  path: string;
  body?: Record<string, unknown>;
  demoMode?: boolean;
  customToken?: string;
  customHost?: string;
}

const ALLOWED_PATHS = ["/live/v1/streams", "/live/v1/lives/", "/live/s_editing/"];
const ALLOWED_VIDU_HOSTS = new Set(["api.vidu.com", "api.vidu.cn"]);

function isValidAllowedPath(path: string): boolean {
  if (!path.startsWith("/") || path.includes("..") || path.includes("//")) {
    return false;
  }
  if (!ALLOWED_PATHS.some((prefix) => path.startsWith(prefix))) {
    return false;
  }
  if (path.startsWith("/live/v1/lives/")) {
    const idPart = path.slice("/live/v1/lives/".length).split("?")[0];
    return /^[a-zA-Z0-9_-]{4,64}$/.test(idPart);
  }
  return true;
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
        resolution: body?.resolution ?? "1080p",
      },
      rtc: {
        provider: "artc",
        app_id: "app_vidu_managed_rtc",
        channel_id: `ch_${liveId}`,
        user_id: `user_${idSuffix}`,
        render_uid: `render_${idSuffix}`,
        token: `rtc_tok_${idSuffix}`,
      },
      render_uid: `render_${idSuffix}`,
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
      resolution: "1080p",
      billing: {
        credits_used: 142,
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
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json(
      { error: "Authentication required to access stream sessions." },
      { status: 401 }
    );
  }

  let payload: ProxyRequestBody;
  try {
    payload = (await req.json()) as ProxyRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400 }
    );
  }

  const method = payload.method;
  if (!["GET", "POST", "WSS"].includes(method)) {
    return NextResponse.json({ error: "Invalid method" }, { status: 400 });
  }

  const path = (payload.path || "").trim();
  if (!isValidAllowedPath(path)) {
    return NextResponse.json(
      { error: "Path must target a valid Vidu S3-Editing endpoint." },
      { status: 400 }
    );
  }

  // Validate stream payload fields & block script payloads
  if (payload.body !== undefined) {
    if (!payload.body || typeof payload.body !== "object" || Array.isArray(payload.body)) {
      return NextResponse.json(
        { error: "body must be a JSON object." },
        { status: 400 }
      );
    }
    const bodyObj = payload.body;
    if (bodyObj.model !== undefined) {
      const mRes = validateEnum(bodyObj.model, "model", ALLOWED_MODELS);
      if (!mRes.ok) return NextResponse.json({ error: mRes.error }, { status: 400 });
    }
    if (bodyObj.resolution !== undefined) {
      const rRes = validateEnum(bodyObj.resolution, "resolution", ALLOWED_RESOLUTIONS);
      if (!rRes.ok) return NextResponse.json({ error: rRes.error }, { status: 400 });
    }
    if (bodyObj.prompt !== undefined) {
      const pRes = validateSafeText(bodyObj.prompt, "prompt", { maxLength: 2000 });
      if (!pRes.ok) return NextResponse.json({ error: pRes.error }, { status: 400 });
    }
    if (bodyObj.reference_images !== undefined) {
      if (!Array.isArray(bodyObj.reference_images) || bodyObj.reference_images.length > 2) {
        return NextResponse.json(
          { error: "reference_images must contain at most 2 images." },
          { status: 400 }
        );
      }
      for (const img of bodyObj.reference_images) {
        if (typeof img !== "string") {
          return NextResponse.json(
            { error: "Each reference_image must be a URL or image data URI." },
            { status: 400 }
          );
        }
        const trimmedImg = img.trim();
        if (trimmedImg.startsWith("data:")) {
          const imgRes = validateImagePayloadSizeAndMime(trimmedImg, "reference_image");
          if (!imgRes.ok) return NextResponse.json({ error: imgRes.error }, { status: 400 });
        } else {
          const urlRes = validateSafeUrl(trimmedImg, "reference_image", {
            required: true,
            allowHttp: false,
          });
          if (!urlRes.ok) return NextResponse.json({ error: urlRes.error }, { status: 400 });
        }
      }
    }
  }

  // Only admins may override token or non-default host
  const normalizedCustomHost = payload.customHost?.trim().replace(/\/+$/, "") || "";
  const isHostOverride =
    normalizedCustomHost.length > 0 && normalizedCustomHost !== DEFAULT_VIDU_HOST;
  if ((payload.customToken?.trim() || isHostOverride) && !ctx.isAdmin) {
    return NextResponse.json(
      { error: "Only admins can override API host or token." },
      { status: 403 }
    );
  }

  const hasCustomAdminToken = Boolean(ctx.isAdmin && payload.customToken?.trim());
  const hasServerKeys = hasAnyViduApiKey();
  const userCreditBalance = ctx.profile
    ? Number(ctx.profile.credits_balance ?? 0)
    : Number(ctx.fallbackBilling?.creditsBalance ?? 0);
  const { defaults: globalDefaults } = await getGlobalStudioDefaults();

  const effectiveBody =
    payload.body && typeof payload.body === "object" && !Array.isArray(payload.body)
      ? { ...payload.body }
      : undefined;

  if (
    effectiveBody &&
    method === "POST" &&
    path.startsWith("/live/v1/streams")
  ) {
    if (!ctx.isAdmin) {
      effectiveBody.model = globalDefaults.model;
      effectiveBody.resolution =
        globalDefaults.model === "vidu-s3" &&
        (globalDefaults.resolution === "480p" ||
          globalDefaults.resolution === "540p")
          ? "720p"
          : globalDefaults.resolution;
      effectiveBody.enhance = Boolean(globalDefaults.enhancePrompt ?? true);
      if (globalDefaults.customPrompt?.trim()) {
        effectiveBody.prompt = globalDefaults.customPrompt.trim();
      }
    } else if (effectiveBody.enhance === undefined) {
      effectiveBody.enhance = Boolean(globalDefaults.enhancePrompt ?? true);
    }
  }

  const useDemo =
    (ctx.isAdmin
      ? Boolean(payload.demoMode)
      : globalDefaults.demoMode) ||
    (!hasCustomAdminToken && !hasServerKeys) ||
    method === "WSS";

  if (useDemo) {
    const demoData = buildDemoResponse(method, path, effectiveBody);
    let obsAccessKey: string | undefined;
    if (path.startsWith("/live/v1/streams")) {
      const live = demoData.live as { id?: string } | undefined;
      if (live?.id) {
        obsAccessKey = generateObsAccessKey();
        await setObsSessionShared({
          liveId: String(live.id),
          active: true,
          demoMode: true,
          model: String(effectiveBody?.model ?? "vidu-s3"),
          outputMode: "subject_and_bg",
          resolution: String(effectiveBody?.resolution ?? "720p"),
          renderUid:
            typeof demoData.render_uid === "string"
              ? demoData.render_uid
              : undefined,
          ownerClerkUserId: ctx.user?.clerkUserId,
          obsAccessKey,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    return NextResponse.json({
      mode: "demo",
      status: 200,
      latency_ms: 42,
      upstream_url: `${DEFAULT_VIDU_HOST}${path}`,
      obsAccessKey,
      creditBalance: userCreditBalance,
      maxSecondsRemaining: null,
      data: demoData,
    });
  }

  // Enforce frozen account & available Goldstream credit balance before spending real Vidu credits
  if (
    method === "POST" &&
    path.startsWith("/live/v1/streams") &&
    !ctx.isAdmin
  ) {
    if (ctx.balanceFrozen) {
      return NextResponse.json(
        {
          error:
            "Your account balance is currently frozen by an administrator. Contact support to unfreeze your credits.",
        },
        { status: 403 }
      );
    }
    if (userCreditBalance <= 0) {
      return NextResponse.json(
        {
          error:
            "Insufficient Goldstream credits. Choose a paid plan or contact support to fund your balance.",
        },
        { status: 402 }
      );
    }
  }

  // Validate upstream host against explicit allowlist (prevents SSRF + API key exfiltration)
  let baseHost = DEFAULT_VIDU_HOST;
  const candidateHost =
    (ctx.isAdmin ? payload.customHost?.trim() : "") ||
    process.env.VIDU_API_HOST?.trim();
  if (candidateHost) {
    try {
      const parsed = new URL(candidateHost);
      if (
        parsed.protocol !== "https:" ||
        !ALLOWED_VIDU_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        return NextResponse.json(
          { error: "Unsupported Vidu API host." },
          { status: 400 }
        );
      }
      baseHost = parsed.origin;
    } catch {
      return NextResponse.json(
        { error: "Invalid customHost URL." },
        { status: 400 }
      );
    }
  }

  // Build ordered key list: admin custom token OR pinned session key (GET) OR multi-key pool
  let keyCandidates: ViduPoolKeyEntry[];
  if (hasCustomAdminToken && payload.customToken?.trim()) {
    keyCandidates = [
      {
        index: 0,
        label: "Custom Admin Token",
        envName: "customToken",
        key: payload.customToken.trim(),
        maskedPrefix: "custom",
      },
    ];
  } else if (method === "GET" && path.startsWith("/live/v1/lives/")) {
    const queryLiveId = path.slice("/live/v1/lives/".length).split("?")[0];
    const obsSession = queryLiveId ? await getObsSessionShared(queryLiveId) : null;
    const allKeys = getConfiguredViduKeys();
    const pinned = obsSession?.viduKeyIndex
      ? getViduKeyByIndex(obsSession.viduKeyIndex)
      : null;
    keyCandidates = pinned
      ? [pinned, ...allKeys.filter((k) => k.index !== pinned.index)]
      : allKeys;
  } else {
    keyCandidates = await getOrderedViduCandidateKeys(baseHost);
  }

  const targetUrl = `${baseHost}${path}`;
  const startedAt = Date.now();

  try {
    let lastStatus = 502;
    let lastParsedData: unknown = null;
    let winningCandidate: ViduPoolKeyEntry | null = null;
    const failovers: string[] = [];

    for (let i = 0; i < keyCandidates.length; i++) {
      const candidate = keyCandidates[i];
      const upstreamRes = await fetch(targetUrl, {
        method: method === "GET" ? "GET" : "POST",
        headers: {
          Authorization: `Token ${candidate.key}`,
          "Content-Type": "application/json",
        },
        body: method === "GET" ? undefined : JSON.stringify(effectiveBody ?? {}),
      });

      const rawText = await upstreamRes.text();
      let parsedData: unknown = rawText;
      try {
        parsedData = JSON.parse(rawText);
      } catch {
        // Keep text response when upstream does not return JSON
      }

      lastStatus = upstreamRes.status;
      lastParsedData = parsedData;

      if (upstreamRes.ok) {
        winningCandidate = candidate;
        if (candidate.index > 0) {
          clearViduKeyExhausted(candidate.key);
        }
        break;
      }

      if (
        candidate.index > 0 &&
        isViduKeyCreditOrQuotaError(upstreamRes.status, parsedData)
      ) {
        markViduKeyExhausted(candidate.key, `HTTP ${upstreamRes.status}`);
        failovers.push(`${candidate.label} (HTTP ${upstreamRes.status})`);
        if (i < keyCandidates.length - 1) {
          continue;
        }
      }

      break;
    }

    const latencyMs = Date.now() - startedAt;
    let obsAccessKey: string | undefined;

    if (
      winningCandidate &&
      method === "POST" &&
      path.startsWith("/live/v1/streams") &&
      lastParsedData &&
      typeof lastParsedData === "object"
    ) {
      const dataObj = lastParsedData as Record<string, unknown>;
      const live = dataObj.live as { id?: string | number } | undefined;
      const liveId =
        live?.id !== undefined && live?.id !== null ? String(live.id) : "";

      if (liveId) {
        const existingObs = await getObsSessionShared(liveId);
        obsAccessKey = existingObs?.obsAccessKey ?? generateObsAccessKey();
        const rtcObj = (dataObj.rtc || dataObj.managed_rtc) as
          | { render_uid?: string }
          | undefined;
        const renderUid =
          typeof dataObj.render_uid === "string"
            ? dataObj.render_uid
            : rtcObj?.render_uid;

        // Register authoritative stream session record before persisting OBS state
        if (isSupabaseConfigured() && ctx.profile) {
          const supabase = getSupabaseAdmin();
          if (supabase) {
            await supabase
              .from("stream_sessions")
              .upsert(
                {
                  user_id: ctx.profile.id,
                  vidu_live_id: liveId,
                  model: String(effectiveBody?.model ?? "vidu-s3"),
                  resolution: String(effectiveBody?.resolution ?? "720p"),
                  status: "waiting",
                  started_at: new Date().toISOString(),
                },
                { onConflict: "vidu_live_id" }
              )
              .then(() => {});
          }
        }

        await setObsSessionShared({
          liveId,
          active: true,
          demoMode: false,
          model: String(effectiveBody?.model ?? "vidu-s3"),
          outputMode: "subject_and_bg",
          resolution: String(effectiveBody?.resolution ?? "720p"),
          renderUid,
          ownerClerkUserId: ctx.user?.clerkUserId,
          obsAccessKey,
          viduKeyIndex:
            winningCandidate.index > 0 ? winningCandidate.index : undefined,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    return NextResponse.json({
      mode: "live",
      status: lastStatus,
      latency_ms: latencyMs,
      upstream_url: targetUrl,
      obsAccessKey,
      viduKeyLabel: ctx.isAdmin ? winningCandidate?.label : undefined,
      failoverHistory:
        ctx.isAdmin && failovers.length > 0 ? failovers : undefined,
      creditBalance: userCreditBalance,
      maxSecondsRemaining: ctx.isAdmin ? null : userCreditBalance,
      data: lastParsedData,
    });
  } catch (err) {
    return NextResponse.json(
      {
        mode: "live",
        status: 502,
        upstream_url: targetUrl,
        error: safePublicErrorMessage(err, "Upstream request failed"),
      },
      { status: 502 }
    );
  }
}
