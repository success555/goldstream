import { redactSensitiveLog } from "@/lib/log-redaction";

export interface ViduStreamSessionInfo {
  liveId: string;
  clientSecret: string;
  connId: string;
  wsUrl: string;
  renderUid?: string;
  streamUrl?: string;
  rtc?: {
    app_id?: string;
    channel_id?: string;
    user_id?: string;
    render_uid?: string;
    token?: string;
    token_expire_at?: string | number;
    provider?: string;
  };
}

export interface EditingSocketHandlers {
  onLog: (msg: string) => void;
  onAckSuccess: (isReconnect?: boolean) => void;
  onError: (err: string) => void;
  onHangup?: (reason: string) => void;
  onClose: () => void;
}

function parseAuthKeyFromStreamUrl(
  streamUrl: string | undefined
): ViduStreamSessionInfo["rtc"] | undefined {
  if (!streamUrl) return undefined;
  try {
    const qIdx = streamUrl.indexOf("auth_key=");
    if (qIdx < 0) return undefined;
    const rawParam = streamUrl.slice(qIdx + "auth_key=".length).split("&")[0];
    const b64 = decodeURIComponent(rawParam);
    const json = JSON.parse(
      typeof window !== "undefined"
        ? window.atob(b64)
        : Buffer.from(b64, "base64").toString("utf8")
    ) as {
      appid?: string;
      channelid?: string;
      userid?: string;
      token?: string;
      timestamp?: number;
    };
    return {
      provider: "artc",
      app_id: json.appid,
      channel_id: json.channelid,
      user_id: json.userid,
      token: b64,
      token_expire_at: json.timestamp,
    };
  } catch {
    return undefined;
  }
}

export function extractEditingSessionInfo(
  data: Record<string, unknown> | undefined,
  host = "https://api.vidu.com"
): ViduStreamSessionInfo | null {
  if (!data) return null;
  const live = data.live as
    | { id?: string | number; stream_url?: string }
    | undefined;
  const liveId = live?.id !== undefined && live?.id !== null ? String(live.id) : "";
  if (!liveId) return null;

  const clientSecret =
    typeof data.client_secret === "string" ? data.client_secret : "";
  const connId =
    typeof data.conn_id === "string" && /^\d+$/.test(data.conn_id)
      ? data.conn_id
      : "1";
  const wsHost = host.replace(/^https?/, "wss").replace(/\/$/, "");
  const query = new URLSearchParams({ conn_id: connId });
  if (clientSecret) {
    query.set("client_secret", clientSecret);
  }
  const wsUrl =
    typeof data.ws_url === "string"
      ? data.ws_url
      : `${wsHost}/live/s_editing/realtime/${liveId}/stream?${query.toString()}`;

  const topRenderUid =
    typeof data.render_uid === "string" ? data.render_uid : undefined;
  const rtcObj = (data.rtc || data.managed_rtc) as
    | ViduStreamSessionInfo["rtc"]
    | undefined;
  const fallbackRtc = parseAuthKeyFromStreamUrl(live?.stream_url);
  const rtc: ViduStreamSessionInfo["rtc"] | undefined = rtcObj
    ? {
        ...rtcObj,
        render_uid: rtcObj.render_uid || topRenderUid,
      }
    : fallbackRtc
    ? {
        ...fallbackRtc,
        render_uid: topRenderUid,
      }
    : undefined;

  return {
    liveId,
    clientSecret,
    connId,
    wsUrl,
    renderUid: topRenderUid || rtc?.render_uid,
    streamUrl: live?.stream_url,
    rtc,
  };
}

/**
 * Connects to Vidu S3-Editing WebSocket and executes the documented
 * conn_init (type: 1) -> conn_init_ack (type: 2) handshake with NOT_READY retry,
 * live S3 prompt/image updates (type: 19 -> type: 104), and hangup (type: 5 / type: 6).
 */
export function connectViduEditingSocket(
  session: ViduStreamSessionInfo,
  demoMode: boolean,
  handlers: EditingSocketHandlers
): {
  sendConfigUpdate: (
    prompt: string,
    images: string[],
    model?: "vidu-s3" | "vidu-s2",
    enhance?: boolean
  ) => void;
  close: () => void;
} {
  let seqId = 1;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  if (demoMode) {
    handlers.onLog(redactSensitiveLog(`Demo WSS connected -> ${session.wsUrl}`));
    handlers.onLog(
      `Sent conn_init (type: 1, live_id: ${session.liveId}, seq_id: 1)`
    );
    retryTimer = setTimeout(() => {
      if (closed) return;
      handlers.onLog("Received conn_init_ack (type: 2, success: true)");
      handlers.onAckSuccess();
    }, 350);

    return {
      sendConfigUpdate: (prompt, images) => {
        seqId += 1;
        handlers.onLog(
          `Sent live target update type=19 (seq_id: ${seqId}, images: ${images.length}, prompt: "${prompt.slice(0, 48)}")`
        );
      },
      close: () => {
        closed = true;
        if (retryTimer) clearTimeout(retryTimer);
        handlers.onLog("Demo WSS closed cleanly.");
        handlers.onClose();
      },
    };
  }

  let currentConnId = /^\d+$/.test(session.connId) ? session.connId : "1";
  let ackedOnce = false;
  let hangupReceived = false;
  let reconnectAttempts = 0;
  const maxReconnectAttempts = 3;
  let ws: WebSocket | null = null;

  const buildReconnectWsUrl = (nextConnId: string): string => {
    try {
      const parsed = new URL(session.wsUrl);
      parsed.searchParams.set("conn_id", nextConnId);
      return parsed.toString();
    } catch {
      return session.wsUrl;
    }
  };

  const sendConnInit = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN || closed) return;
    const packet = {
      type: 1,
      live_id: session.liveId,
      conn_id: currentConnId,
      seq_id: seqId,
      payload: {
        conn_init: {
          version: 1,
        },
      },
    };
    ws.send(JSON.stringify(packet));
    handlers.onLog(`Sent conn_init (conn_id: ${currentConnId}, seq_id: ${seqId})`);
  };

  const openSocket = (targetUrl: string) => {
    try {
      ws = new WebSocket(targetUrl);
    } catch (err) {
      handlers.onError(
        err instanceof Error ? err.message : "Failed to open Vidu WebSocket"
      );
      return;
    }

    ws.onopen = () => {
      handlers.onLog(redactSensitiveLog(`WSS opened -> ${targetUrl}`));
      sendConnInit();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: number;
          seq_id?: number;
          payload?: {
            conn_init_ack?: {
              success?: boolean;
              error_code?: string;
              error_msg?: string;
            };
            hangup?: { hangup_reason?: string };
            msg?: {
              source?: string;
              success?: boolean;
              code?: string;
              message?: string;
            };
          };
          hangup?: { hangup_reason?: string };
        };

        const ack = msg?.payload?.conn_init_ack;
        if (ack) {
          if (ack.success) {
            if (retryTimer) clearTimeout(retryTimer);
            const isReconnect = ackedOnce;
            ackedOnce = true;
            reconnectAttempts = 0;
            handlers.onLog(
              isReconnect
                ? "Reconnected conn_init_ack (success: true)"
                : "Received conn_init_ack (success: true)"
            );
            handlers.onAckSuccess(isReconnect);
          } else if (ack.error_code === "NOT_READY" || !ack.error_code) {
            handlers.onLog(
              `Render node warming up (${ack.error_code || "NOT_READY"}); retrying conn_init in 2s...`
            );
            seqId += 1;
            retryTimer = setTimeout(sendConnInit, 2000);
          } else {
            handlers.onError(
              `Vidu init failed (${ack.error_code}): ${ack.error_msg || ""}`
            );
          }
          return;
        }

        if (msg.type === 104 && msg.payload?.msg?.source === "editing") {
          const res = msg.payload.msg;
          handlers.onLog(
            res.success
              ? `Live effect update applied (seq_id: ${msg.seq_id})`
              : `Live effect update failed: ${res.code || "error"} - ${res.message || ""}`
          );
          return;
        }

        if (msg.type === 6) {
          hangupReceived = true;
          const reason =
            msg.payload?.hangup?.hangup_reason ||
            msg.hangup?.hangup_reason ||
            "session_ended";
          handlers.onLog(`Session hangup from Vidu: ${reason}`);
          handlers.onHangup?.(reason);
          return;
        }

        handlers.onLog(redactSensitiveLog(`WSS message: ${String(ev.data).slice(0, 180)}`));
      } catch {
        handlers.onLog(redactSensitiveLog(`WSS raw frame: ${String(ev.data).slice(0, 120)}`));
      }
    };

    ws.onerror = () => {
      if (!closed && !hangupReceived) {
        handlers.onLog("Vidu WebSocket hiccup detected.");
      }
    };

    ws.onclose = (ev) => {
      if (retryTimer) clearTimeout(retryTimer);
      if (
        !closed &&
        !hangupReceived &&
        ackedOnce &&
        ev.code !== 4001 &&
        reconnectAttempts < maxReconnectAttempts
      ) {
        reconnectAttempts += 1;
        const delayMs = 1200 * Math.pow(2, reconnectAttempts - 1);
        currentConnId = String((Number.parseInt(currentConnId, 10) || 1) + 1);
        seqId += 1;
        handlers.onLog(
          `WS dropped (code ${ev.code}). Reconnecting within 15s grace window (#${reconnectAttempts}, conn_id: ${currentConnId})...`
        );
        retryTimer = setTimeout(() => {
          if (!closed && !hangupReceived) {
            openSocket(buildReconnectWsUrl(currentConnId));
          }
        }, delayMs);
        return;
      }

      if (!closed) {
        handlers.onClose();
      }
    };
  };

  openSocket(session.wsUrl);

  return {
    sendConfigUpdate: (
      prompt,
      images,
      model = "vidu-s3",
      enhance = false
    ) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      seqId += 1;
      if (model === "vidu-s3") {
        ws.send(
          JSON.stringify({
            type: 19,
            live_id: session.liveId,
            conn_id: currentConnId,
            seq_id: seqId,
            payload: {
              editing: {
                prompt,
                images,
                enhance,
              },
            },
          })
        );
      } else {
        ws.send(
          JSON.stringify({
            type: 13,
            live_id: session.liveId,
            conn_id: currentConnId,
            seq_id: seqId,
            payload: {
              switch_prompt: {
                editing_type: "subject_replacement",
                prompts: images[0]
                  ? [{ type: "image", content: images[0] }]
                  : [{ type: "text", content: prompt }],
              },
            },
          })
        );
      }
      handlers.onLog(`Sent live effect update (seq_id: ${seqId}, images: ${images.length})`);
    },
    close: () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        seqId += 1;
        ws.send(
          JSON.stringify({
            type: 5,
            live_id: session.liveId,
            conn_id: currentConnId,
            seq_id: seqId,
            payload: { hangup: { hangup_reason: "user_hangup" } },
          })
        );
      }
      ws?.close();
      handlers.onClose();
    },
  };
}
