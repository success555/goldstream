"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Loader2,
  MonitorPlay,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Tv,
  Video,
} from "lucide-react";
import {
  DEFAULT_GOLDSTREAM_TUTORIAL,
  type GoldstreamTutorial,
  type TutorialStep,
} from "@/lib/tutorial";
import { authFetch } from "@/lib/clerk-client-auth";

interface TutorialSectionProps {
  isAdmin?: boolean;
  signedIn?: boolean;
  startEditing?: boolean;
  onConsumeStartEditing?: () => void;
  onOpenStudio?: () => void;
}

function getYouTubeEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname.includes("youtube.com") &&
      parsed.searchParams.get("v")
    ) {
      return `https://www.youtube.com/embed/${encodeURIComponent(
        parsed.searchParams.get("v") || ""
      )}`;
    }
    if (parsed.hostname === "youtu.be" && parsed.pathname.length > 1) {
      return `https://www.youtube.com/embed/${encodeURIComponent(
        parsed.pathname.slice(1)
      )}`;
    }
  } catch {
    return null;
  }
  return null;
}

export function TutorialSection({
  isAdmin = false,
  signedIn = false,
  startEditing = false,
  onConsumeStartEditing,
  onOpenStudio,
}: TutorialSectionProps) {
  const [tutorial, setTutorial] = useState<GoldstreamTutorial>(
    DEFAULT_GOLDSTREAM_TUTORIAL
  );
  const [draft, setDraft] = useState<GoldstreamTutorial>(
    DEFAULT_GOLDSTREAM_TUTORIAL
  );
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    authFetch("/api/tutorial", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.tutorial) {
          setTutorial(data.tutorial);
          setDraft(data.tutorial);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (startEditing && isAdmin) {
      setDraft(tutorial);
      setEditing(true);
      setFeedback(null);
      onConsumeStartEditing?.();
    }
  }, [startEditing, isAdmin, tutorial, onConsumeStartEditing]);

  const updateStepList = (
    listKey: "usageSteps" | "obsSteps",
    index: number,
    patch: Partial<TutorialStep>
  ) => {
    setDraft((prev) => ({
      ...prev,
      [listKey]: prev[listKey].map((item, idx) =>
        idx === index ? { ...item, ...patch } : item
      ),
    }));
  };

  const addStep = (listKey: "usageSteps" | "obsSteps") => {
    setDraft((prev) => ({
      ...prev,
      [listKey]: [
        ...prev[listKey],
        {
          title: "New Step",
          description: "Describe what the user should do here.",
          highlight: "",
        },
      ],
    }));
  };

  const removeStep = (listKey: "usageSteps" | "obsSteps", index: number) => {
    setDraft((prev) => {
      if (prev[listKey].length <= 1) return prev;
      return {
        ...prev,
        [listKey]: prev[listKey].filter((_, idx) => idx !== index),
      };
    });
  };

  const moveStep = (
    listKey: "usageSteps" | "obsSteps",
    index: number,
    direction: -1 | 1
  ) => {
    setDraft((prev) => {
      const next = [...prev[listKey]];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, [listKey]: next };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch("/api/tutorial", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tutorial: draft }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data?.error || "Unable to save tutorial changes.",
        });
      } else {
        setTutorial(data.tutorial);
        setDraft(data.tutorial);
        setEditing(false);
        setFeedback({
          type: "success",
          message: "Tutorial & OBS guide saved for all users.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error saving tutorial.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch("/api/tutorial", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data?.error || "Unable to reset tutorial.",
        });
      } else {
        setTutorial(data.tutorial);
        setDraft(data.tutorial);
        setEditing(false);
        setFeedback({
          type: "success",
          message: "Tutorial restored to default content.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error resetting tutorial.",
      });
    } finally {
      setSaving(false);
    }
  };

  const youtubeEmbed = tutorial.videoUrl
    ? getYouTubeEmbedUrl(tutorial.videoUrl)
    : null;
  const isDirectVideo = Boolean(
    tutorial.videoUrl && /\.(mp4|webm|mov)(\?|$)/i.test(tutorial.videoUrl)
  );

  return (
    <div className="space-y-8 pb-12">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#111216] p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="max-w-3xl space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
              <BookOpen className="h-3.5 w-3.5" />
              User Tutorial &amp; OBS Setup Guide
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
              {tutorial.heroTitle}
            </h1>
            <p className="text-sm leading-relaxed text-zinc-300">
              {tutorial.heroSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onOpenStudio && (
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:brightness-105"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {signedIn ? "Open Dashboard Studio" : "Try Live Studio"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (!editing) {
                    setDraft(tutorial);
                  }
                  setEditing((v) => !v);
                  setFeedback(null);
                }}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                  editing
                    ? "border-amber-500 bg-amber-500/20 text-amber-200"
                    : "border-white/15 bg-zinc-900 text-white hover:border-amber-500/40"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                {editing ? "Close Tutorial Editor" : "Edit Tutorial & OBS Guide"}
              </button>
            )}
          </div>
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-2xl border p-4 text-xs ${
            feedback.type === "success"
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/35 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Admin Editor Panel */}
      {isAdmin && editing && (
        <section className="space-y-6 rounded-3xl border border-amber-500/40 bg-[#111216] p-6 shadow-xl shadow-amber-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="text-lg font-bold text-white">
                Admin Tutorial &amp; OBS Guide Editor
              </h2>
              <p className="text-xs text-zinc-400">
                Changes save to Supabase and immediately update the live guide for all users.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleResetDefault}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Default
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:brightness-105 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Tutorial
              </button>
            </div>
          </div>

          {/* Hero & Video Fields */}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Page Title
              </label>
              <input
                type="text"
                value={draft.heroTitle}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, heroTitle: e.target.value }))
                }
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Optional Walkthrough Video URL (https:// YouTube or MP4)
              </label>
              <input
                type="url"
                value={draft.videoUrl}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, videoUrl: e.target.value }))
                }
                placeholder="https://www.youtube.com/watch?v=... or https://.../demo.mp4"
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Page Subtitle
              </label>
              <textarea
                rows={2}
                value={draft.heroSubtitle}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, heroSubtitle: e.target.value }))
                }
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
              />
            </div>
          </div>

          {/* Part 1 Steps Editor */}
          <div className="space-y-3 rounded-2xl border border-white/10 bg-zinc-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-amber-300">
                  Part 1 Heading (How to Use Goldstream)
                </label>
                <input
                  type="text"
                  value={draft.usageTitle}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, usageTitle: e.target.value }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => addStep("usageSteps")}
                className="mt-5 inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Step
              </button>
            </div>

            <div className="space-y-3">
              {draft.usageSteps.map((step, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-xl border border-white/10 bg-[#111216] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">
                      STEP {idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveStep("usageSteps", idx, -1)}
                        disabled={idx === 0}
                        className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-white disabled:opacity-30"
                        title="Move Up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStep("usageSteps", idx, 1)}
                        disabled={idx === draft.usageSteps.length - 1}
                        className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-white disabled:opacity-30"
                        title="Move Down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeStep("usageSteps", idx)}
                        disabled={draft.usageSteps.length <= 1}
                        className="rounded-lg border border-rose-500/25 p-1.5 text-rose-300 hover:bg-rose-500/10 disabled:opacity-30"
                        title="Delete Step"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    <input
                      type="text"
                      value={step.title}
                      onChange={(e) =>
                        updateStepList("usageSteps", idx, { title: e.target.value })
                      }
                      placeholder="Step title"
                      className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white focus:border-amber-500/60 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={step.highlight ?? ""}
                      onChange={(e) =>
                        updateStepList("usageSteps", idx, {
                          highlight: e.target.value,
                        })
                      }
                      placeholder="Short tip / badge (optional)"
                      className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-amber-200 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={step.description}
                    onChange={(e) =>
                      updateStepList("usageSteps", idx, {
                        description: e.target.value,
                      })
                    }
                    placeholder="Step instructions"
                    className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500/60 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Part 2 OBS Steps Editor */}
          <div className="space-y-3 rounded-2xl border border-white/10 bg-zinc-950/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex-1 space-y-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-amber-300">
                    Part 2 Heading (OBS Setup Guide)
                  </label>
                  <input
                    type="text"
                    value={draft.obsTitle}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, obsTitle: e.target.value }))
                    }
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">
                    Part 2 Subtitle
                  </label>
                  <input
                    type="text"
                    value={draft.obsSubtitle}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        obsSubtitle: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white focus:border-amber-500/60 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => addStep("obsSteps")}
                className="mt-5 inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Add OBS Step
              </button>
            </div>

            <div className="space-y-3">
              {draft.obsSteps.map((step, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-xl border border-white/10 bg-[#111216] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-emerald-400">
                      OBS STEP {idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveStep("obsSteps", idx, -1)}
                        disabled={idx === 0}
                        className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStep("obsSteps", idx, 1)}
                        disabled={idx === draft.obsSteps.length - 1}
                        className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeStep("obsSteps", idx)}
                        disabled={draft.obsSteps.length <= 1}
                        className="rounded-lg border border-rose-500/25 p-1.5 text-rose-300 hover:bg-rose-500/10 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    <input
                      type="text"
                      value={step.title}
                      onChange={(e) =>
                        updateStepList("obsSteps", idx, { title: e.target.value })
                      }
                      placeholder="OBS Step title"
                      className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white focus:border-amber-500/60 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={step.highlight ?? ""}
                      onChange={(e) =>
                        updateStepList("obsSteps", idx, {
                          highlight: e.target.value,
                        })
                      }
                      placeholder="OBS path / setting highlight"
                      className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-emerald-200 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={step.description}
                    onChange={(e) =>
                      updateStepList("obsSteps", idx, {
                        description: e.target.value,
                      })
                    }
                    placeholder="OBS Step instructions"
                    className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500/60 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Troubleshooting Tips Editor */}
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              Troubleshooting Tips (one tip per line)
            </label>
            <textarea
              rows={4}
              value={draft.troubleshootingTips.join("\n")}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  troubleshootingTips: e.target.value.split("\n"),
                }))
              }
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-xs text-white focus:border-amber-500/60 focus:outline-none"
            />
          </div>
        </section>
      )}

      {/* Optional Admin-Configured Walkthrough Video */}
      {tutorial.videoUrl && (
        <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#111216] p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Video className="h-4 w-4 text-amber-400" />
            Video Walkthrough
          </div>
          {youtubeEmbed ? (
            <div className="aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-black">
              <iframe
                src={youtubeEmbed}
                title="Goldstream Tutorial Video"
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : isDirectVideo ? (
            <video
              src={tutorial.videoUrl}
              controls
              className="aspect-video w-full rounded-2xl border border-white/10 bg-black"
            />
          ) : (
            <a
              href={tutorial.videoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              Watch Video Tutorial
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          )}
        </section>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
          Loading latest tutorial...
        </div>
      )}

      {/* Part 1: How to Use Goldstream */}
      <section className="space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <h2 className="text-xl font-bold text-white">{tutorial.usageTitle}</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {tutorial.usageSteps.map((step, idx) => (
            <div
              key={`${step.title}-${idx}`}
              className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#111216] p-5 transition hover:border-amber-500/30"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-300">
                    STEP {String(idx + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="mt-3 text-base font-bold text-white">
                  {step.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                  {step.description}
                </p>
              </div>
              {step.highlight && (
                <div className="mt-4 rounded-xl border border-white/10 bg-zinc-950/70 px-3 py-2 text-[11px] font-medium text-amber-200/90">
                  Tip: {step.highlight}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Part 2: OBS Connection Guide */}
      <section className="space-y-5 rounded-3xl border border-amber-500/25 bg-[#111216] p-6 sm:p-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <Tv className="h-4 w-4" />
              OBS Studio Virtual Camera Setup
            </div>
            <h2 className="text-xl font-bold text-white sm:text-2xl">
              {tutorial.obsTitle}
            </h2>
            <p className="max-w-3xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
              {tutorial.obsSubtitle}
            </p>
          </div>

          <div className="shrink-0 rounded-2xl border border-white/10 bg-zinc-950/80 px-4 py-3 font-mono text-[11px] text-zinc-300">
            <div>Source: Browser</div>
            <div className="text-amber-300">Size: 1280 &times; 720 (or 1080p)</div>
            <div className="text-emerald-300">Output: OBS Virtual Camera</div>
          </div>
        </div>

        <div className="space-y-3">
          {tutorial.obsSteps.map((step, idx) => (
            <div
              key={`${step.title}-${idx}`}
              className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-zinc-950/70 p-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex items-start gap-3.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-xs font-extrabold text-zinc-950">
                  {idx + 1}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">{step.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                    {step.description}
                  </p>
                </div>
              </div>
              {step.highlight && (
                <code className="max-w-full break-words self-start rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-200 sm:shrink-0">
                  {step.highlight}
                </code>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-4 text-[11px] text-zinc-400">
          <MonitorPlay className="h-4 w-4 text-amber-400" />
          <span>Compatible with OBS Virtual Camera in:</span>
          {["Zoom", "Discord", "WhatsApp Desktop", "Telegram Desktop", "Google Meet"].map(
            (app) => (
              <span
                key={app}
                className="rounded-full border border-white/10 bg-zinc-900 px-2.5 py-0.5 text-zinc-200"
              >
                {app}
              </span>
            )
          )}
        </div>
      </section>

      {/* Part 3: Troubleshooting & Tips */}
      <section className="rounded-2xl border border-white/10 bg-[#111216] p-6">
        <div className="mb-3 flex items-center gap-2 text-base font-bold text-white">
          <HelpCircle className="h-4 w-4 text-amber-400" />
          Quick Tips &amp; Troubleshooting
        </div>
        <ul className="space-y-2">
          {tutorial.troubleshootingTips.map((tip, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2.5 text-xs leading-relaxed text-zinc-300"
            >
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
