"use client";

import React, { useRef, useState } from "react";
import {
  Radio,
  Send,
  PlugZap,
  Unplug,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import { redactSensitiveLog } from "@/lib/log-redaction";

interface WsLogEntry {
  id: string;
  direction: "sent" | "received" | "system";
  timestamp: string;
  payload: string;
}

interface WebSocketLabSectionProps {
  demoMode: boolean;
}

export function WebSocketLabSection({ demoMode }: WebSocketLabSectionProps) {
  const [liveId, setLiveId] = useState("live_edit_310a99f2");
  const [connId, setConnId] = useState("conn_gs_01");
  const [clientSecret, setClientSecret] = useState("cs_edit_91a03bc2");
  const [connected, setConnected] = useState(false);
  const [handshakeAcked, setHandshakeAcked] = useState(false);
  const [customJson, setCustomJson] = useState(
    JSON.stringify(
      {
        type: 1,
        live_id: "live_edit_310a99f2",
        seq_id: 2,
        payload: {
          update_editing_config: {
            prompt: "Translate the live camera feed into the uploaded target character",
            reference_images: ["data:image/jpeg;base64,<uploaded_target_image>"],
          },
        },
      },
      null,
      2
    )
  );
  const [logs, setLogs] = useState<WsLogEntry[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  const wsUrl = `wss://api.vidu.com/live/s_editing/realtime/${liveId}/stream?conn_id=${connId}&client_secret=${clientSecret}`;

  const pushLog = (direction: WsLogEntry["direction"], payload: string) => {
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        direction,
        timestamp: new Date().toLocaleTimeString(),
        payload: redactSensitiveLog(payload),
      },
      ...prev,
    ]);
  };

  const handleConnect = () => {
    if (demoMode) {
      setConnected(true);
      setHandshakeAcked(false);
      pushLog("system", `Connected (Demo WSS) -> ${wsUrl}`);
      return;
    }

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        pushLog("system", `Connected (Live WSS) -> ${wsUrl}`);
      };
      ws.onmessage = (ev) => {
        pushLog("received", String(ev.data));
        try {
          const parsed = JSON.parse(String(ev.data)) as {
            payload?: { conn_init_ack?: { success?: boolean } };
          };
          if (parsed?.payload?.conn_init_ack?.success) {
            setHandshakeAcked(true);
          }
        } catch {
          // ignore non-JSON messages
        }
      };
      ws.onerror = () => {
        pushLog("system", "WebSocket error occurred (check live_id and client_secret).");
      };
      ws.onclose = () => {
        setConnected(false);
        setHandshakeAcked(false);
        pushLog("system", "WebSocket connection closed.");
      };
    } catch (err) {
      pushLog(
        "system",
        err instanceof Error ? err.message : "Failed to initialize WebSocket"
      );
    }
  };

  const sendPacket = (obj: Record<string, unknown>) => {
    const serialized = JSON.stringify(obj);
    pushLog("sent", serialized);

    if (!demoMode && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(serialized);
      return;
    }

    setTimeout(() => {
      const payloadObj = obj.payload as
        | { conn_init?: unknown; hangup?: unknown }
        | undefined;
      if (payloadObj?.conn_init) {
        setHandshakeAcked(true);
        pushLog(
          "received",
          JSON.stringify({
            type: 2,
            seq_id: (obj.seq_id as number | undefined) ?? 1,
            payload: {
              conn_init_ack: {
                success: true,
              },
            },
          })
        );
      } else if (payloadObj?.hangup) {
        setConnected(false);
        setHandshakeAcked(false);
        pushLog("received", JSON.stringify({ type: 2, status: "closed" }));
      } else {
        pushLog(
          "received",
          JSON.stringify({
            type: 2,
            success: true,
            applied_at_ms: Date.now(),
          })
        );
      }
    }, 180);
  };

  const handleDisconnect = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setConnected(false);
    setHandshakeAcked(false);
    pushLog("system", "Disconnected.");
  };

  const handleSendCustom = () => {
    try {
      const parsed = JSON.parse(customJson) as Record<string, unknown>;
      sendPacket(parsed);
    } catch {
      pushLog("system", "Invalid JSON packet. Please check syntax.");
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="rounded-2xl border border-white/10 bg-[#111216] p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Vidu S3-Editing WebSocket Lab
            </h1>
            <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
              Test the <code className="text-amber-300">conn_init</code> handshake,
              live target image/prompt updates, and <code className="text-zinc-200">client_secret</code> auth.
            </p>
          </div>
          <span className="inline-flex w-fit rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 font-mono text-xs font-semibold text-amber-300">
            S3 Editing WSS
          </span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#111216] p-5 lg:col-span-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                live_id
              </label>
              <input
                type="text"
                value={liveId}
                onChange={(e) => setLiveId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs text-white focus:border-amber-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                conn_id
              </label>
              <input
                type="text"
                value={connId}
                onChange={(e) => setConnId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs text-white focus:border-amber-500/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              client_secret
            </label>
            <input
              type="text"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs text-white focus:border-amber-500/60 focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-white/10 bg-zinc-950 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Target WSS URL
            </p>
            <code className="mt-1 block break-all font-mono text-[11px] text-amber-300">
              {wsUrl}
            </code>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {!connected ? (
              <button
                type="button"
                onClick={handleConnect}
                className="col-span-2 flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950"
              >
                <PlugZap className="h-4 w-4" />
                1. Open WebSocket ({demoMode ? "Demo" : "Live"})
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    sendPacket({
                      type: 1,
                      live_id: liveId,
                      seq_id: 1,
                      payload: {
                        conn_init: {
                          version: 1,
                        },
                      },
                    })
                  }
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300"
                >
                  2. Send conn_init
                </button>

                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Close Socket
                </button>
              </>
            )}
          </div>

          <div className="border-t border-white/10 pt-4">
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Runtime Control Payload
            </label>
            <textarea
              rows={6}
              value={customJson}
              onChange={(e) => setCustomJson(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-zinc-950 p-3 font-mono text-xs text-white focus:border-amber-500/60 focus:outline-none"
            />
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                disabled={!connected}
                onClick={handleSendCustom}
                className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5 text-amber-400" />
                3. Dispatch Frame
              </button>
              <button
                type="button"
                disabled={!connected}
                onClick={() =>
                  sendPacket({
                    type: 1,
                    live_id: liveId,
                    seq_id: 99,
                    payload: { hangup: {} },
                  })
                }
                className="flex min-h-[42px] items-center justify-center rounded-xl border border-white/10 px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/5 disabled:opacity-40"
              >
                Hangup
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#111216] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <Radio
                className={`h-4 w-4 ${
                  connected ? "animate-pulse text-emerald-400" : "text-zinc-500"
                }`}
              />
              <span className="text-xs font-semibold text-white">
                WebSocket Event Stream
              </span>
              {handshakeAcked && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  conn_init_ack: true
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLogs([])}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-white/5 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>

          <div className="min-h-[320px] flex-1 space-y-2.5 overflow-y-auto bg-zinc-950 p-4">
            {logs.length === 0 ? (
              <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-zinc-300">
                  No WebSocket frames logged yet
                </p>
                <p className="mt-1 max-w-xs text-xs text-zinc-500">
                  Open the WebSocket connection and send <code className="text-amber-300">conn_init</code> to observe the handshake sequence.
                </p>
              </div>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-white/10 bg-[#111216] p-3"
                >
                  <div className="mb-1 flex items-center justify-between text-[10px]">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold uppercase ${
                        entry.direction === "sent"
                          ? "text-amber-300"
                          : entry.direction === "received"
                          ? "text-emerald-300"
                          : "text-sky-300"
                      }`}
                    >
                      {entry.direction === "sent" && (
                        <ArrowUpRight className="h-3 w-3" />
                      )}
                      {entry.direction === "received" && (
                        <ArrowDownLeft className="h-3 w-3" />
                      )}
                      {entry.direction}
                    </span>
                    <span className="font-mono text-zinc-500">
                      {entry.timestamp}
                    </span>
                  </div>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-zinc-200">
                    {entry.payload}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
