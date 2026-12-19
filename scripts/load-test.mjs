#!/usr/bin/env node
/**
 * Goldstream 5,000-User Load Test Harness (zero external dependencies)
 *
 * Safely runs multi-endpoint virtual user journeys and high-concurrency spikes
 * against a target Goldstream server.
 */

import http from "node:http";
import https from "node:https";
import { execFileSync, spawn } from "node:child_process";
import { performance } from "node:perf_hooks";

function parseArgs(argv) {
  const opts = {
    url: "http://127.0.0.1:3018",
    spawnLocal: false,
    port: 3018,
    users: 5000,
    concurrency: 250,
    ssrEveryNUsers: 5,
    spikeConcurrency: 1000,
    spikeRequests: 5000,
    ssrBurstRequests: 500,
    ssrBurstConcurrency: 250,
    timeoutMs: 30000,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--url" && next) {
      opts.url = next.replace(/\/+$/, "");
      i++;
    } else if (arg === "--spawn-local") {
      opts.spawnLocal = true;
    } else if (arg === "--port" && next) {
      opts.port = Math.max(1024, Number(next) || 3018);
      opts.url = `http://127.0.0.1:${opts.port}`;
      i++;
    } else if (arg === "--users" && next) {
      opts.users = Math.max(1, Number(next) || 5000);
      i++;
    } else if (arg === "--concurrency" && next) {
      opts.concurrency = Math.max(1, Number(next) || 250);
      i++;
    } else if (arg === "--ssr-every" && next) {
      opts.ssrEveryNUsers = Math.max(1, Number(next) || 5);
      i++;
    } else if (arg === "--spike-concurrency" && next) {
      opts.spikeConcurrency = Math.max(1, Number(next) || 1000);
      i++;
    } else if (arg === "--spike-requests" && next) {
      opts.spikeRequests = Math.max(1, Number(next) || 5000);
      i++;
    } else if (arg === "--ssr-burst-requests" && next) {
      opts.ssrBurstRequests = Math.max(1, Number(next) || 500);
      i++;
    } else if (arg === "--ssr-burst-concurrency" && next) {
      opts.ssrBurstConcurrency = Math.max(1, Number(next) || 250);
      i++;
    } else if (arg === "--timeout-ms" && next) {
      opts.timeoutMs = Math.max(1000, Number(next) || 30000);
      i++;
    }
  }
  return opts;
}

function getProcessMemoryMB(pid) {
  if (!pid) return null;
  try {
    if (process.platform === "win32") {
      const out = execFileSync(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { encoding: "utf8" }
      ).trim();
      // Format: "node.exe","12345","Console","1","123,456 K"
      const match = out.match(/"([\d,]+)\s*K"\s*$/i);
      if (match) {
        const kb = Number(match[1].replace(/,/g, ""));
        return Number((kb / 1024).toFixed(1));
      }
    }
  } catch {
    return null;
  }
  return null;
}

function createAgent(isHttps, maxSockets) {
  const Agent = isHttps ? https.Agent : http.Agent;
  return new Agent({
    keepAlive: true,
    keepAliveMsecs: 10000,
    maxSockets,
    maxFreeSockets: Math.min(maxSockets, 256),
  });
}

function doRequest({
  targetUrl,
  path,
  method = "GET",
  body,
  headers = {},
  agent,
  timeoutMs,
}) {
  const url = new URL(path, targetUrl);
  const lib = url.protocol === "https:" ? https : http;
  const payload = body !== undefined ? JSON.stringify(body) : null;

  const reqHeaders = {
    Connection: "keep-alive",
    ...headers,
  };
  if (payload !== null) {
    reqHeaders["Content-Type"] = "application/json";
    reqHeaders["Content-Length"] = Buffer.byteLength(payload);
  }

  return new Promise((resolve) => {
    const start = performance.now();
    let settled = false;
    let deadlineTimer = null;
    const finish = (status, bytes, error = null) => {
      if (settled) return;
      settled = true;
      if (deadlineTimer) clearTimeout(deadlineTimer);
      resolve({
        status,
        bytes,
        latencyMs: performance.now() - start,
        error,
      });
    };

    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: reqHeaders,
        agent,
        timeout: timeoutMs,
      },
      (res) => {
        let bytes = 0;
        res.on("data", (chunk) => {
          bytes += chunk.length;
        });
        res.on("end", () => {
          finish(res.statusCode || 0, bytes, null);
        });
        res.on("error", (err) => {
          finish(0, bytes, err?.code || err?.message || "ERR_RES");
        });
      }
    );

    deadlineTimer = setTimeout(() => {
      req.destroy(new Error("E_DEADLINE"));
      finish(0, 0, "E_DEADLINE");
    }, timeoutMs);

    req.on("timeout", () => {
      req.destroy(new Error("ETIMEDOUT"));
    });

    req.on("error", (err) => {
      finish(0, 0, err?.code || err?.message || "ERR_UNKNOWN");
    });

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.floor((p / 100) * sorted.length)
  );
  return Number(sorted[idx].toFixed(2));
}

function summarizeMetrics(name, results, wallMs) {
  const latencies = [];
  const statuses = {};
  const errors = {};
  let totalBytes = 0;
  let failedCount = 0;

  for (const r of results) {
    latencies.push(r.latencyMs);
    totalBytes += r.bytes;
    const key = r.status > 0 ? String(r.status) : "ERR";
    statuses[key] = (statuses[key] || 0) + 1;
    if (r.status === 0 || r.status >= 500) {
      failedCount++;
      const errKey = r.error || `HTTP_${r.status}`;
      errors[errKey] = (errors[errKey] || 0) + 1;
    }
  }

  latencies.sort((a, b) => a - b);
  const total = results.length;
  const durationSec = wallMs / 1000;

  return {
    phase: name,
    totalRequests: total,
    durationSec: Number(durationSec.toFixed(2)),
    rps: Number((total / Math.max(durationSec, 0.001)).toFixed(1)),
    throughputMBps: Number(
      (totalBytes / (1024 * 1024) / Math.max(durationSec, 0.001)).toFixed(2)
    ),
    errorRatePct: Number(((failedCount / Math.max(total, 1)) * 100).toFixed(3)),
    statuses,
    errors: Object.keys(errors).length > 0 ? errors : undefined,
    latencyMs: {
      min: Number((latencies[0] ?? 0).toFixed(2)),
      p50: percentile(latencies, 50),
      p90: percentile(latencies, 90),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
      max: Number((latencies[latencies.length - 1] ?? 0).toFixed(2)),
    },
  };
}

async function runVirtualUsersPhase(opts, agent) {
  const apiSteps = [
    { label: "GET /api/pricing", path: "/api/pricing", method: "GET" },
    { label: "GET /api/vidu/status", path: "/api/vidu/status", method: "GET" },
    { label: "GET /api/auth/me", path: "/api/auth/me", method: "GET" },
    {
      label: "GET /api/vidu/obs/:id",
      path: "/api/vidu/obs/load_test_live?key=invalid",
      method: "GET",
    },
    {
      label: "POST /api/vidu/proxy (unauth guard)",
      path: "/api/vidu/proxy",
      method: "POST",
      body: { path: "/live/v1/streams", method: "POST", body: {} },
    },
  ];
  const ssrStep = { label: "GET / (SSR)", path: "/", method: "GET" };

  const perEndpoint = {
    [ssrStep.label]: [],
    ...Object.fromEntries(apiSteps.map((s) => [s.label, []])),
  };
  const allResults = [];
  let nextUser = 0;
  let completedUsers = 0;

  const start = performance.now();
  async function worker(workerId) {
    while (true) {
      const vu = nextUser++;
      if (vu >= opts.users) break;
      const fakeIp = `10.${(vu >> 16) & 255}.${(vu >> 8) & 255}.${
        (vu & 255) || 1
      }`;
      const steps =
        vu % opts.ssrEveryNUsers === 0 ? [ssrStep, ...apiSteps] : apiSteps;

      for (const step of steps) {
        const res = await doRequest({
          targetUrl: opts.url,
          path: step.path,
          method: step.method,
          body: step.body,
          headers: {
            "X-Load-Test-VU": `vu-${vu}-w${workerId}`,
            "X-Forwarded-For": fakeIp,
          },
          agent,
          timeoutMs: opts.timeoutMs,
        });
        perEndpoint[step.label].push(res);
        allResults.push(res);
      }
      completedUsers++;
      if (completedUsers % 1000 === 0 || completedUsers === opts.users) {
        console.error(
          `[load-test] Phase 1 progress: ${completedUsers}/${opts.users} VUs (${allResults.length} reqs)`
        );
      }
    }
  }

  await Promise.all(
    Array.from({ length: opts.concurrency }, (_, idx) => worker(idx))
  );
  const wallMs = performance.now() - start;

  return {
    overall: summarizeMetrics(
      `Phase 1: ${opts.users} Virtual Users (${opts.concurrency} concurrent)`,
      allResults,
      wallMs
    ),
    endpoints: [ssrStep, ...apiSteps].map((step) =>
      summarizeMetrics(step.label, perEndpoint[step.label], wallMs)
    ),
  };
}

async function runBurstPhase(opts, agent, path, label, count, concurrency) {
  const results = new Array(count);
  let nextReq = 0;
  let done = 0;
  const start = performance.now();

  async function worker() {
    while (true) {
      const idx = nextReq++;
      if (idx >= count) break;
      results[idx] = await doRequest({
        targetUrl: opts.url,
        path,
        method: "GET",
        headers: { "X-Load-Test-Spike": String(idx) },
        agent,
        timeoutMs: opts.timeoutMs,
      });
      done++;
      if (done % 1000 === 0 && done < count) {
        console.error(`[load-test] ${label} progress: ${done}/${count}`);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const wallMs = performance.now() - start;
  return summarizeMetrics(
    `Phase 2 (${label}): ${count} reqs @ ${concurrency} concurrent`,
    results,
    wallMs
  );
}

async function startLocalIsolatedServer(port) {
  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    VIDU_API_KEY: "",
    RESEND_API_KEY: "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const srv = spawn(
    process.execPath,
    ["./node_modules/next/dist/bin/next", "start", "-p", String(port)],
    { env, stdio: ["ignore", "pipe", "pipe"] }
  );
  let stderrLines = 0;
  const stderrSample = [];
  srv.stderr.on("data", (chunk) => {
    const text = chunk.toString("utf8");
    const lines = text.split(/\r?\n/).filter(Boolean);
    stderrLines += lines.length;
    for (const line of lines) {
      if (stderrSample.length < 10) stderrSample.push(line);
    }
  });
  srv.stdout.resume();

  const target = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    const probe = await doRequest({
      targetUrl: target,
      path: "/api/vidu/status",
      timeoutMs: 2000,
    });
    if (probe.status === 200) {
      return {
        pid: srv.pid,
        getStats: () => ({ stderrLines, stderrSample }),
        stop: () => {
          if (!srv.killed) srv.kill("SIGKILL");
        },
      };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!srv.killed) srv.kill("SIGKILL");
  throw new Error(
    `Local server on port ${port} failed to become ready within 15s`
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const isHttps = opts.url.startsWith("https://");
  const localSrv = opts.spawnLocal
    ? await startLocalIsolatedServer(opts.port)
    : null;

  try {
    const warmupAgent = createAgent(isHttps, 10);
    const probe = await doRequest({
      targetUrl: opts.url,
      path: "/api/vidu/status",
      agent: warmupAgent,
      timeoutMs: 5000,
    });
    warmupAgent.destroy();

    if (probe.status === 0) {
      console.error(
        `Cannot reach ${opts.url} (${probe.error}). Start Goldstream first (e.g., npm run start).`
      );
      process.exit(1);
    }

    const memBeforeMB = localSrv ? getProcessMemoryMB(localSrv.pid) : null;

    const agent1 = createAgent(isHttps, opts.concurrency);
    console.error(
      `[load-test] Starting Phase 1: ${opts.users} VUs @ ${opts.concurrency} concurrent...`
    );
    const phase1 = await runVirtualUsersPhase(opts, agent1);
    agent1.destroy();
    console.error(
      `[load-test] Phase 1 done in ${phase1.overall.durationSec}s (${phase1.overall.rps} req/s)`
    );

    const agent2 = createAgent(isHttps, opts.spikeConcurrency);
    console.error(
      `[load-test] Starting Phase 2a: API burst ${opts.spikeRequests} @ ${opts.spikeConcurrency} concurrent...`
    );
    const spikeApi = await runBurstPhase(
      opts,
      agent2,
      "/api/vidu/status",
      "API status burst",
      opts.spikeRequests,
      opts.spikeConcurrency
    );
    console.error(
      `[load-test] Phase 2a done in ${spikeApi.durationSec}s (${spikeApi.rps} req/s)`
    );
    agent2.destroy();

    const agent3 = createAgent(isHttps, opts.ssrBurstConcurrency);
    console.error(
      `[load-test] Starting Phase 2b: SSR burst ${opts.ssrBurstRequests} @ ${opts.ssrBurstConcurrency} concurrent...`
    );
    const spikeLanding = await runBurstPhase(
      opts,
      agent3,
      "/",
      "SSR page burst",
      opts.ssrBurstRequests,
      opts.ssrBurstConcurrency
    );
    console.error(
      `[load-test] Phase 2b done in ${spikeLanding.durationSec}s (${spikeLanding.rps} req/s)`
    );
    agent3.destroy();

    const memAfterMB = localSrv ? getProcessMemoryMB(localSrv.pid) : null;
    const srvStats = localSrv ? localSrv.getStats() : undefined;

    console.log(
      JSON.stringify(
        {
          target: opts.url,
          virtualUsers: opts.users,
          journeyConcurrency: opts.concurrency,
          spikeConcurrency: opts.spikeConcurrency,
          serverMemoryMB: localSrv
            ? { before: memBeforeMB, after: memAfterMB }
            : undefined,
          serverStderrLines: srvStats?.stderrLines,
          serverStderrSample: srvStats?.stderrSample?.length
            ? srvStats.stderrSample
            : undefined,
          phase1_virtualUserJourney: phase1.overall,
          phase1_perEndpoint: phase1.endpoints,
          phase2_spikes: [spikeApi, spikeLanding],
        },
        null,
        2
      )
    );
  } finally {
    localSrv?.stop();
  }
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
