export type HttpMethod = "GET" | "POST" | "WSS";

export interface ApiParam {
  name: string;
  type: string;
  required: boolean;
  defaultValue?: string;
  description: string;
}

export interface ApiEndpointDoc {
  id: string;
  category: "Stream Editing" | "Session Management";
  title: string;
  badge: string;
  method: HttpMethod;
  path: string;
  summary: string;
  pipelineNotes: string[];
  params: ApiParam[];
  samplePayload?: Record<string, unknown>;
  sampleResponse: Record<string, unknown>;
}

export const VIDU_DOC_SOURCE = "https://platform.vidu.com/vidu-stream/doc";
export const DEFAULT_VIDU_HOST = "https://api.vidu.com";

export const VIDU_QUICKSTART_STEPS = [
  {
    step: "01",
    title: "Capture Default Camera",
    description:
      "Access the device's default camera (and optional mic) in the browser via getUserMedia and upload your target output image.",
  },
  {
    step: "02",
    title: "Create Stream Session",
    description:
      "Send POST /live/v1/streams from your backend with Authorization: Token vda_xxx, model: vidu-s3, prompt, and reference_images.",
  },
  {
    step: "03",
    title: "WebSocket conn_init Handshake",
    description:
      "Open WSS /live/s_editing/realtime/{live_id}/stream with client_secret, send type: 1 conn_init, and wait for conn_init_ack.success = true.",
  },
  {
    step: "04",
    title: "Stream & Swap Targets Live",
    description:
      "Publish your camera track via RTC, subscribe to render_uid for the transformed output, and push live prompt/image updates over WebSocket.",
  },
];

export const VIDU_ENDPOINTS: ApiEndpointDoc[] = [
  {
    id: "editing-realtime-session",
    category: "Stream Editing",
    title: "Create Real-time Stream Editing Session",
    badge: "Vidu S3-Editing",
    method: "POST",
    path: "/live/v1/streams",
    summary:
      "Initializes a Vidu S3-Editing real-time video stream transformation session that translates incoming live camera frames using your prompt and uploaded reference image.",
    pipelineNotes: [
      "When model is vidu-s3, editing_type MUST be omitted (Vidu infers the transformation from prompt and reference_images).",
      "After creation, connect to WSS /live/s_editing/realtime/{live_id}/stream using the returned client_secret.",
      "Returns live.id, client_secret, and managed_rtc / rtc credentials including render_uid.",
    ],
    params: [
      {
        name: "model",
        type: "string",
        required: true,
        defaultValue: "vidu-s3",
        description: "Stream editing model (vidu-s3 or vidu-s2).",
      },
      {
        name: "prompt",
        type: "string",
        required: false,
        description:
          "Natural-language instruction describing how the live camera stream should be translated into the reference image.",
      },
      {
        name: "reference_images",
        type: "array",
        required: false,
        description:
          "Reference image URI(s) or Base64 data URI(s) driving the target subject, style, outfit, or background.",
      },
      {
        name: "managed_rtc",
        type: "object",
        required: false,
        description: "Use Vidu-managed WebRTC transport (pass empty object {}).",
      },
      {
        name: "resolution",
        type: "string",
        required: false,
        defaultValue: "720p",
        description: "Real-time stream output resolution (540p, 720p, 1080p).",
      },
      {
        name: "editing_type",
        type: "string (vidu-s2 only)",
        required: false,
        description:
          "Only valid for vidu-s2 (must be omitted when model is vidu-s3).",
      },
    ],
    samplePayload: {
      model: "vidu-s3",
      prompt:
        "Translate the live camera subject seamlessly into the uploaded target character image while preserving real-time pose and expressions.",
      reference_images: ["data:image/jpeg;base64,<uploaded_target_image>"],
      managed_rtc: {},
      resolution: "720p",
    },
    sampleResponse: {
      live: {
        id: "live_edit_310a99f2",
        status: "waiting",
        model: "vidu-s3",
        resolution: "720p",
      },
      rtc: {
        provider: "managed_rtc",
        app_id: "app_vidu_managed_rtc",
        channel_id: "ch_live_edit_310a99f2",
        user_id: "user_01",
        render_uid: "render_01",
        token: "rtc_tok_xxxx",
      },
      client_secret: "cs_edit_91a03bc2",
      ws_url:
        "wss://api.vidu.com/live/s_editing/realtime/live_edit_310a99f2/stream?conn_id=conn_01&client_secret=cs_edit_91a03bc2",
    },
  },
  {
    id: "editing-realtime-ws",
    category: "Stream Editing",
    title: "Real-time Editing Control WebSocket",
    badge: "WSS Signaling",
    method: "WSS",
    path: "/live/s_editing/realtime/{live_id}/stream",
    summary:
      "WebSocket control channel for Vidu S3-Editing sessions. Handles the type: 1 conn_init handshake, zero-downtime target image/prompt updates, and hangup.",
    pipelineNotes: [
      "Send type: 1 conn_init immediately upon open and wait for conn_init_ack.success = true (retry every ~3s if warming up).",
      "Update prompts or uploaded reference images dynamically without dropping RTC video.",
    ],
    params: [
      {
        name: "live_id",
        type: "string (path)",
        required: true,
        description: "Editing session ID from POST /live/v1/streams.",
      },
      {
        name: "conn_id",
        type: "string (query)",
        required: true,
        description: "Client connection identifier.",
      },
      {
        name: "client_secret",
        type: "string (query)",
        required: true,
        description: "Session-scoped secret for browser authentication.",
      },
    ],
    samplePayload: {
      type: 1,
      live_id: "live_edit_310a99f2",
      seq_id: 1,
      payload: {
        conn_init: {
          version: 1,
        },
      },
    },
    sampleResponse: {
      type: 2,
      seq_id: 1,
      payload: {
        conn_init_ack: {
          success: true,
        },
      },
    },
  },
  {
    id: "session-query",
    category: "Session Management",
    title: "Query Live Session & Billing",
    badge: "Telemetry",
    method: "GET",
    path: "/live/v1/lives/{live_id}",
    summary:
      "Retrieves live stream editing session status, elapsed streaming duration, model metadata, and billing metrics for a given live_id.",
    pipelineNotes: [
      "Useful for dashboard status polling and usage reconciliation.",
      "Replace {live_id} with the ID returned from POST /live/v1/streams.",
    ],
    params: [
      {
        name: "live_id",
        type: "string (path)",
        required: true,
        description: "Unique identifier of the real-time stream editing session.",
      },
    ],
    sampleResponse: {
      id: "live_edit_310a99f2",
      status: "running",
      model: "vidu-s3",
      duration_seconds: 184,
      resolution: "720p",
      billing: {
        credits_used: 4.6,
        unit: "credits",
      },
    },
  },
];

export function generateSnippet(
  endpoint: ApiEndpointDoc,
  lang: "curl" | "typescript" | "python",
  host = DEFAULT_VIDU_HOST,
  payloadOverride?: string
): string {
  const resolvedPath = endpoint.path
    .replace("{live_id}", "live_edit_310a99f2")
    .replace(/\/$/, "");
  const bodyStr =
    payloadOverride ??
    (endpoint.samplePayload ? JSON.stringify(endpoint.samplePayload, null, 2) : "");

  if (endpoint.method === "WSS") {
    const wsUrl = `${host.replace(/^https?/, "wss")}${resolvedPath}?conn_id=conn_01&client_secret=<client_secret>`;
    if (lang === "curl") {
      return `# Connect with websocat or any WSS client\nwebsocat "${wsUrl}"\n\n# Send immediately after open:\n${bodyStr}`;
    }
    if (lang === "typescript") {
      return `const ws = new WebSocket(\n  "${wsUrl}"\n);\n\nws.onopen = () => {\n  ws.send(JSON.stringify(${bodyStr.replace(/\n/g, "\n  ")}));\n};\n\nws.onmessage = (event) => {\n  const msg = JSON.parse(event.data);\n  console.log("Vidu Stream Event:", msg);\n};`;
    }
    return `import asyncio, json, websockets\n\nasync def connect():\n    uri = "${wsUrl}"\n    async with websockets.connect(uri) as ws:\n        await ws.send(json.dumps(${bodyStr}))\n        print(await ws.recv())\n\nasyncio.run(connect())`;
  }

  const fullUrl = `${host}${resolvedPath}`;
  if (lang === "curl") {
    if (endpoint.method === "GET") {
      return `curl -X GET "${fullUrl}" \\\n  -H "Authorization: Token vda_your_api_key"`;
    }
    return `curl -X POST "${fullUrl}" \\\n  -H "Authorization: Token vda_your_api_key" \\\n  -H "Content-Type: application/json" \\\n  -d '${bodyStr}'`;
  }

  if (lang === "typescript") {
    if (endpoint.method === "GET") {
      return `const res = await fetch("${fullUrl}", {\n  method: "GET",\n  headers: {\n    Authorization: \`Token \${process.env.VIDU_API_KEY}\`,\n  },\n});\nconst data = await res.json();`;
    }
    return `const res = await fetch("${fullUrl}", {\n  method: "POST",\n  headers: {\n    Authorization: \`Token \${process.env.VIDU_API_KEY}\`,\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify(${bodyStr.replace(/\n/g, "\n  ")}),\n});\nconst data = await res.json();`;
  }

  if (endpoint.method === "GET") {
    return `import os, requests\n\nres = requests.get(\n    "${fullUrl}",\n    headers={"Authorization": f"Token {os.environ['VIDU_API_KEY']}"},\n)\nprint(res.json())`;
  }
  return `import os, requests\n\npayload = ${bodyStr}\nres = requests.post(\n    "${fullUrl}",\n    headers={\n        "Authorization": f"Token {os.environ['VIDU_API_KEY']}",\n        "Content-Type": "application/json",\n    },\n    json=payload,\n)\nprint(res.json())`;
}
