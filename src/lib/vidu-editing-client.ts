export interface ViduStreamSessionInfo {
  liveId: string;
  clientSecret: string;
  wsUrl: string;
  rtc?: {
    app_id?: string;
    channel_id?: string;
    user_id?: string;
    render_uid?: string;
    token?: string;
    provider?: string;
  };
}

export interface EditingSocketHandlers {
  onLog: (msg: string) => void;
  onAckSuccess: () => void;
  onError: (err: string) => void;
  onClose: () => void;
}

export function extractEditingSessionInfo(
  data: Record<string, unknown> | undefined,
  host = "https://api.vidu.com"
): ViduStreamSessionInfo | null {
  if (!data) return null;
  const live = data.live as { id?: string } | undefined;
  const liveId = live?.id;
  if (!liveId) return null;

  const clientSecret =
    typeof data.client_secret === "string" ? data.client_secret : "";
  const connId =
    typeof data.conn_id === "string" ? data.conn_id : "conn_gs_01";
  const wsHost = host.replace(/^https?/, "wss").replace(/\/$/, "");
  const wsUrl =
    typeof data.ws_url === "string"
      ? data.ws_url
      : `${wsHost}/live/s_editing/realtime/${liveId}/stream?conn_id=${connId}&client_secret=${clientSecret}`;

  const rtcRaw = (data.rtc || data.managed_rtc) as
    | ViduStreamSessionInfo["rtc"]
    | undefined;

  return {
    liveId,
    clientSecret,
    wsUrl,
    rtc: rtcRaw,
  };
}

/**
 * Connects to Vidu S3-Editing WebSocket and executes the documented
 * conn_init (type: 1) -> conn_init_ack (type: 2) handshake with 3s retry.
 */
export function connectViduEditingSocket(
  session: ViduStreamSessionInfo,
  demoMode: boolean,
  handlers: EditingSocketHandlers
): {
  sendConfigUpdate: (prompt: string, referenceImages: string[]) => void;
  close: () => void;
} {
  let seqId = 1;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  if (demoMode) {
    handlers.onLog(`Demo WSS connected -> ${session.wsUrl}`);
    handlers.onLog(
      `Sent conn_init (type: 1, live_id: ${session.liveId}, seq_id: 1)`
    );
    retryTimer = setTimeout(() => {
      if (closed) return;
      handlers.onLog("Received conn_init_ack (type: 2, success: true)");
      handlers.onAckSuccess();
    }, 350);

    return {
      sendConfigUpdate: (prompt, referenceImages) => {
        seqId += 1;
        handlers.onLog(
          `Sent live target update (seq_id: ${seqId}, refs: ${referenceImages.length}, prompt: "${prompt.slice(0, 48)}")`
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

  let ws: WebSocket | null = null;
  try {
    ws = new WebSocket(session.wsUrl);
  } catch (err) {
    handlers.onError(
      err instanceof Error ? err.message : "Failed to open Vidu WebSocket"
    );
    return {
      sendConfigUpdate: () => {},
      close: () => {},
    };
  }

  const sendConnInit = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN || closed) return;
    const packet = {
      type: 1,
      live_id: session.liveId,
      seq_id: seqId,
      payload: {
        conn_init: {
          version: 1,
        },
      },
    };
    ws.send(JSON.stringify(packet));
    handlers.onLog(`Sent conn_init (seq_id: ${seqId})`);
  };

  ws.onopen = () => {
    handlers.onLog(`WSS opened -> ${session.wsUrl}`);
    sendConnInit();
  };

  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as {
        type?: number;
        payload?: { conn_init_ack?: { success?: boolean } };
      };
      const ack = msg?.payload?.conn_init_ack;
      if (ack) {
        if (ack.success) {
          handlers.onLog("Received conn_init_ack (success: true)");
          handlers.onAckSuccess();
        } else {
          handlers.onLog("Render node warming up (success: false); retrying conn_init in 3s...");
          seqId += 1;
          retryTimer = setTimeout(sendConnInit, 3000);
        }
        return;
      }
      handlers.onLog(`WSS message: ${String(ev.data).slice(0, 180)}`);
    } catch {
      handlers.onLog(`WSS raw frame: ${String(ev.data).slice(0, 120)}`);
    }
  };

  ws.onerror = () => {
    handlers.onError("Vidu WebSocket error (verify client_secret & live_id).");
  };

  ws.onclose = () => {
    if (!closed) {
      handlers.onClose();
    }
  };

  return {
    sendConfigUpdate: (prompt, referenceImages) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      seqId += 1;
      ws.send(
        JSON.stringify({
          type: 1,
          live_id: session.liveId,
          seq_id: seqId,
          payload: {
            update_editing_config: {
              editing_type: "subject_replacement",
              prompt,
              reference_images: referenceImages,
            },
          },
        })
      );
      handlers.onLog(`Sent live target update (seq_id: ${seqId})`);
    },
    close: () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        seqId += 1;
        ws.send(
          JSON.stringify({
            type: 1,
            live_id: session.liveId,
            seq_id: seqId,
            payload: { hangup: {} },
          })
        );
      }
      ws?.close();
      handlers.onClose();
    },
  };
}
