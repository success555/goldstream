"use client";

import React, { useMemo, useState } from "react";
import {
  Search,
  Copy,
  Check,
  Play,
  Loader2,
  ExternalLink,
  BookOpen,
} from "lucide-react";
import { authFetch } from "@/lib/clerk-client-auth";
import {
  VIDU_ENDPOINTS,
  VIDU_DOC_SOURCE,
  generateSnippet,
  type ApiEndpointDoc,
} from "@/lib/vidu-docs";

interface ApiDocsSectionProps {
  demoMode: boolean;
  customToken: string;
  customHost: string;
}

const CATEGORIES = [
  "All",
  "Stream Editing",
  "Session Management",
] as const;

function methodBadgeStyle(method: ApiEndpointDoc["method"]): string {
  if (method === "POST") {
    return "border-amber-500/30 bg-amber-500/15 text-amber-300";
  }
  if (method === "GET") {
    return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
  }
  return "border-sky-500/30 bg-sky-500/15 text-sky-300";
}

export function ApiDocsSection({
  demoMode,
  customToken,
  customHost,
}: ApiDocsSectionProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedId, setSelectedId] = useState<string>(VIDU_ENDPOINTS[0].id);
  const [lang, setLang] = useState<"curl" | "typescript" | "python">("curl");
  const [copiedCode, setCopiedCode] = useState(false);

  const [payloadDraft, setPayloadDraft] = useState<string>(() =>
    VIDU_ENDPOINTS[0].samplePayload
      ? JSON.stringify(VIDU_ENDPOINTS[0].samplePayload, null, 2)
      : ""
  );
  const [tryResponse, setTryResponse] = useState<string | null>(null);
  const [tryError, setTryError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const filteredEndpoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return VIDU_ENDPOINTS.filter((ep) => {
      const catMatch =
        selectedCategory === "All" || ep.category === selectedCategory;
      const queryMatch =
        !q ||
        ep.title.toLowerCase().includes(q) ||
        ep.path.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q);
      return catMatch && queryMatch;
    });
  }, [searchQuery, selectedCategory]);

  const activeEndpoint =
    VIDU_ENDPOINTS.find((ep) => ep.id === selectedId) ?? VIDU_ENDPOINTS[0];

  const handleSelectEndpoint = (ep: ApiEndpointDoc) => {
    setSelectedId(ep.id);
    setPayloadDraft(
      ep.samplePayload ? JSON.stringify(ep.samplePayload, null, 2) : ""
    );
    setTryResponse(null);
    setTryError(null);
  };

  const codeSnippet = useMemo(
    () =>
      generateSnippet(
        activeEndpoint,
        lang,
        customHost || undefined,
        payloadDraft || undefined
      ),
    [activeEndpoint, lang, customHost, payloadDraft]
  );

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(codeSnippet);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleTryIt = async () => {
    setRunning(true);
    setTryError(null);

    let parsedBody: Record<string, unknown> | undefined = undefined;
    if (activeEndpoint.method !== "GET" && payloadDraft.trim()) {
      try {
        parsedBody = JSON.parse(payloadDraft) as Record<string, unknown>;
      } catch {
        setTryError("Request body must be valid JSON before sending.");
        setRunning(false);
        return;
      }
    }

    const resolvedPath = activeEndpoint.path.replace(
      "{live_id}",
      "live_edit_310a99f2"
    );

    try {
      const res = await authFetch("/api/vidu/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: activeEndpoint.method,
          path: resolvedPath,
          body: parsedBody,
          demoMode,
          customToken: customToken || undefined,
          customHost: customHost || undefined,
        }),
      });
      const json = await res.json();
      setTryResponse(JSON.stringify(json, null, 2));
    } catch (err) {
      setTryError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Search */}
      <div className="rounded-2xl border border-white/10 bg-[#111216] p-4 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-amber-400" />
              <h1 className="text-xl font-bold text-white sm:text-2xl">
                Goldstream API Documentation
              </h1>
            </div>
            <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
              Interactive Vidu Stream reference (Auth: <code className="text-amber-300">Authorization: Token vda_xxx</code>, <code className="text-zinc-200">snake_case</code> JSON).
            </p>
          </div>

          <a
            href={VIDU_DOC_SOURCE}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] w-fit items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
          >
            Official Vidu Stream Docs
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {/* Search + Category Filter Pills */}
        <div className="mt-4 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search endpoints, paths, or parameters (e.g. streams, editing, reference_images)..."
              className="w-full rounded-xl border border-white/10 bg-zinc-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
          </div>

          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  selectedCategory === cat
                    ? "bg-amber-500 text-zinc-950"
                    : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Responsive Docs Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Endpoint Navigation List */}
        <aside className="lg:col-span-4">
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
            {filteredEndpoints.map((ep) => {
              const isSelected = ep.id === activeEndpoint.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => handleSelectEndpoint(ep)}
                  className={`min-w-[230px] shrink-0 rounded-2xl border p-3.5 text-left transition lg:min-w-0 ${
                    isSelected
                      ? "border-amber-500/50 bg-amber-500/10"
                      : "border-white/10 bg-[#111216] hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${methodBadgeStyle(
                        ep.method
                      )}`}
                    >
                      {ep.method}
                    </span>
                    <span className="truncate text-[11px] text-zinc-400">
                      {ep.badge}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-white">
                    {ep.title}
                  </p>
                  <code className="mt-1 block truncate font-mono text-[11px] text-zinc-400">
                    {ep.path}
                  </code>
                </button>
              );
            })}

            {filteredEndpoints.length === 0 && (
              <div className="w-full rounded-2xl border border-white/10 bg-[#111216] p-6 text-center text-xs text-zinc-400">
                No endpoints match your filter.
              </div>
            )}
          </div>
        </aside>

        {/* Endpoint Detail & Interactive Runner */}
        <div className="space-y-6 lg:col-span-8">
          {/* Summary Card */}
          <div className="rounded-2xl border border-white/10 bg-[#111216] p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-md border px-2.5 py-0.5 font-mono text-xs font-bold ${methodBadgeStyle(
                  activeEndpoint.method
                )}`}
              >
                {activeEndpoint.method}
              </span>
              <code className="break-all font-mono text-xs text-amber-300 sm:text-sm">
                {activeEndpoint.path}
              </code>
            </div>

            <h2 className="mt-3 text-xl font-bold text-white">
              {activeEndpoint.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-300">
              {activeEndpoint.summary}
            </p>

            <ul className="mt-4 space-y-1.5 border-t border-white/10 pt-4">
              {activeEndpoint.pipelineNotes.map((note) => (
                <li
                  key={note}
                  className="flex items-start gap-2 text-xs text-zinc-400"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Parameters (Cards on Mobile, Table on Tablet+) */}
          <div className="rounded-2xl border border-white/10 bg-[#111216] p-5 sm:p-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-200">
              Parameters
            </h3>

            {/* Mobile Parameter Cards */}
            <div className="mt-4 space-y-3 sm:hidden">
              {activeEndpoint.params.map((p) => (
                <div
                  key={p.name}
                  className="rounded-xl border border-white/10 bg-zinc-950/80 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-xs font-semibold text-amber-300">
                      {p.name}
                    </code>
                    <span className="rounded bg-white/5 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                      {p.type}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-400">{p.description}</p>
                  <div className="mt-2 flex items-center gap-2 text-[10px]">
                    <span
                      className={
                        p.required ? "font-semibold text-rose-300" : "text-zinc-500"
                      }
                    >
                      {p.required ? "Required" : "Optional"}
                    </span>
                    {p.defaultValue && (
                      <span className="text-zinc-500">
                        Default: <code className="text-zinc-300">{p.defaultValue}</code>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop/Tablet Parameter Table */}
            <div className="mt-4 hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-zinc-400">
                    <th className="pb-2.5 pr-4 font-semibold">Field</th>
                    <th className="pb-2.5 pr-4 font-semibold">Type</th>
                    <th className="pb-2.5 pr-4 font-semibold">Required</th>
                    <th className="pb-2.5 font-semibold">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activeEndpoint.params.map((p) => (
                    <tr key={p.name} className="align-top">
                      <td className="py-3 pr-4 font-mono font-medium text-amber-300">
                        {p.name}
                      </td>
                      <td className="py-3 pr-4 font-mono text-zinc-300">
                        {p.type}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            p.required
                              ? "bg-rose-500/15 text-rose-300"
                              : "bg-white/5 text-zinc-400"
                          }`}
                        >
                          {p.required ? "Required" : "Optional"}
                        </span>
                      </td>
                      <td className="py-3 text-zinc-300">
                        {p.description}
                        {p.defaultValue && (
                          <span className="ml-1.5 text-zinc-500">
                            (Default: <code className="text-zinc-300">{p.defaultValue}</code>)
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Code Examples */}
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111216]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div className="flex gap-1.5">
                {(["curl", "typescript", "python"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLang(l)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize transition ${
                      lang === l
                        ? "bg-amber-500 text-zinc-950"
                        : "bg-white/5 text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {l === "curl" ? "cURL" : l}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300 transition hover:bg-white/10"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedCode ? "Copied" : "Copy"}
              </button>
            </div>

            <pre className="overflow-x-auto bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-200">
              {codeSnippet}
            </pre>
          </div>

          {/* Interactive Try-It Runner */}
          <div className="rounded-2xl border border-white/10 bg-[#111216] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Interactive API Try-It Runner
                </h3>
                <p className="text-xs text-zinc-400">
                  {demoMode
                    ? "Running against Goldstream Demo Simulator."
                    : "Sending live request via Goldstream server proxy."}
                </p>
              </div>

              <button
                type="button"
                onClick={handleTryIt}
                disabled={running}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:brightness-105 disabled:opacity-60"
              >
                {running ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Execute Request
              </button>
            </div>

            {activeEndpoint.method !== "GET" && (
              <div className="mt-4">
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Editable JSON Payload
                </label>
                <textarea
                  rows={8}
                  value={payloadDraft}
                  onChange={(e) => setPayloadDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-zinc-950 p-3.5 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                />
              </div>
            )}

            {tryError && (
              <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                {tryError}
              </div>
            )}

            <div className="mt-4">
              <p className="mb-1.5 text-xs font-medium text-zinc-400">
                {tryResponse ? "Live Proxy Response" : "Sample Response Schema"}
              </p>
              <pre className="max-h-72 overflow-x-auto overflow-y-auto rounded-xl border border-white/10 bg-zinc-950 p-4 font-mono text-xs text-emerald-300">
                {tryResponse ??
                  JSON.stringify(activeEndpoint.sampleResponse, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
