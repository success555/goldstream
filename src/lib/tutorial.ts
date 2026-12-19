import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export interface TutorialStep {
  title: string;
  description: string;
  highlight?: string;
}

export interface GoldstreamTutorial {
  heroTitle: string;
  heroSubtitle: string;
  videoUrl: string;
  usageTitle: string;
  usageSteps: TutorialStep[];
  obsTitle: string;
  obsSubtitle: string;
  obsSteps: TutorialStep[];
  troubleshootingTips: string[];
}

export const DEFAULT_GOLDSTREAM_TUTORIAL: GoldstreamTutorial = {
  heroTitle: "How to Use Goldstream & Connect to OBS",
  heroSubtitle:
    "Follow this step-by-step walkthrough to transform your live camera into any uploaded image and send the output straight into OBS Studio Virtual Camera.",
  videoUrl: "",
  usageTitle: "Part 1: Using Goldstream Live Studio",
  usageSteps: [
    {
      title: "Sign In & Confirm Your Credit Balance",
      description:
        "Create an account or sign in to open your Dashboard. Active streaming uses 1 credit per second of live Gold stream Ai transformation.",
      highlight: "Top bar shows your live credit balance",
    },
    {
      title: "Allow Default Camera & Microphone",
      description:
        "Click Start Camera if prompted and grant browser permissions for your webcam (or front/rear mobile camera) and default microphone.",
      highlight: "Works on desktop browsers and mobile Chrome/Safari",
    },
    {
      title: "Upload Target Image & Optional Background",
      description:
        "Upload a clear PNG, JPEG, or WebP portrait under Target Subject Image. Choose Both, Image, or Background mode depending on what you want transformed.",
      highlight: "Front-facing, well-lit reference photos give best results",
    },
    {
      title: "Click Start Live Transform",
      description:
        "Press Start Live Transform to begin real-time translation. You can swap target images or backgrounds mid-stream without restarting, and click Stop when finished.",
      highlight: "Billing stops immediately when you stop the stream",
    },
  ],
  obsTitle: "Part 2: Connecting Output to OBS Studio",
  obsSubtitle:
    "Use OBS Studio's Browser Source and Virtual Camera to share your transformed video output in Zoom, Discord, WhatsApp Desktop, Telegram Desktop, or Google Meet.",
  obsSteps: [
    {
      title: "Copy Your Private OBS Display Stream Link",
      description:
        "Once your Goldstream live session starts, locate the OBS Studio Display Stream Link panel on the right side of the Dashboard and click Copy OBS Link.",
      highlight: "Includes your private ?hud=0&key=... access token",
    },
    {
      title: "Add a Browser Source in OBS Studio",
      description:
        "Open OBS Studio on your computer. In the Sources panel at the bottom, click + (Add) and choose Browser. Give it a name like Goldstream Output and click OK.",
      highlight: "OBS Sources → + → Browser",
    },
    {
      title: "Paste URL & Set Resolution",
      description:
        "Paste your copied Goldstream OBS link into the URL box. Set Width to 1280 and Height to 720 (or 1920 × 1080 for 1080p), then click OK.",
      highlight: "Recommended: Width 1280 × Height 720, 30 fps",
    },
    {
      title: "Start OBS Virtual Camera",
      description:
        "Click Start Virtual Camera inside OBS Studio's Controls dock (bottom-right). Your transformed Goldstream feed now behaves like a standard PC webcam.",
      highlight: "OBS Controls → Start Virtual Camera",
    },
    {
      title: "Select OBS Virtual Camera in Any App",
      description:
        "Open Zoom, Discord, WhatsApp Desktop, Telegram Desktop, or Meet → go to Video Settings → choose OBS Virtual Camera as your camera device.",
      highlight: "Keep your Goldstream browser tab open while streaming",
    },
  ],
  troubleshootingTips: [
    "Always keep the Goldstream Dashboard browser tab open and active while OBS is receiving your stream—closing or logging out ends the stream immediately.",
    "Never share your copied OBS link publicly, as it includes your session access key (?key=...).",
    "If OBS shows a blank frame after switching networks or restarting a stream, open the Browser Source Properties in OBS and click 'Refresh cache of current page'.",
    "For the best lip sync, upload a front-facing photo with a relaxed/neutral mouth (avoid wide fixed smiles), light your face clearly, and in OBS Studio set Mic Audio Sync Offset (~1800–2200 ms under Advanced Audio Properties) to match Vidu's ~2s cloud rendering latency.",
  ],
};

function sanitizeSafeUrl(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

function sanitizeSteps(
  raw: unknown,
  fallback: TutorialStep[],
  maxItems = 12
): TutorialStep[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned: TutorialStep[] = [];
  for (const item of raw.slice(0, maxItems)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title ?? "").trim().slice(0, 140);
    const description = String(obj.description ?? "").trim().slice(0, 600);
    const highlight = String(obj.highlight ?? "").trim().slice(0, 140);
    if (!title || !description) continue;
    cleaned.push({
      title,
      description,
      ...(highlight ? { highlight } : {}),
    });
  }
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeTips(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = raw
    .slice(0, 15)
    .map((item) => String(item ?? "").trim().slice(0, 400))
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeTutorialContent(
  raw: Partial<GoldstreamTutorial> | null | undefined
): GoldstreamTutorial {
  const src = raw ?? {};
  return {
    heroTitle:
      String(src.heroTitle ?? "").trim().slice(0, 140) ||
      DEFAULT_GOLDSTREAM_TUTORIAL.heroTitle,
    heroSubtitle:
      String(src.heroSubtitle ?? "").trim().slice(0, 400) ||
      DEFAULT_GOLDSTREAM_TUTORIAL.heroSubtitle,
    videoUrl: sanitizeSafeUrl(src.videoUrl),
    usageTitle:
      String(src.usageTitle ?? "").trim().slice(0, 120) ||
      DEFAULT_GOLDSTREAM_TUTORIAL.usageTitle,
    usageSteps: sanitizeSteps(
      src.usageSteps,
      DEFAULT_GOLDSTREAM_TUTORIAL.usageSteps
    ),
    obsTitle:
      String(src.obsTitle ?? "").trim().slice(0, 120) ||
      DEFAULT_GOLDSTREAM_TUTORIAL.obsTitle,
    obsSubtitle:
      String(src.obsSubtitle ?? "").trim().slice(0, 400) ||
      DEFAULT_GOLDSTREAM_TUTORIAL.obsSubtitle,
    obsSteps: sanitizeSteps(src.obsSteps, DEFAULT_GOLDSTREAM_TUTORIAL.obsSteps),
    troubleshootingTips: sanitizeTips(
      src.troubleshootingTips,
      DEFAULT_GOLDSTREAM_TUTORIAL.troubleshootingTips
    ),
  };
}

let cachedTutorial: {
  data: GoldstreamTutorial;
  source: "supabase" | "default";
  expiresAt: number;
} | null = null;

export async function getGoldstreamTutorial(): Promise<{
  tutorial: GoldstreamTutorial;
  source: "supabase" | "default";
}> {
  if (cachedTutorial && cachedTutorial.expiresAt > Date.now()) {
    return { tutorial: cachedTutorial.data, source: cachedTutorial.source };
  }

  if (!isSupabaseConfigured()) {
    return { tutorial: DEFAULT_GOLDSTREAM_TUTORIAL, source: "default" };
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { tutorial: DEFAULT_GOLDSTREAM_TUTORIAL, source: "default" };
  }

  const { data, error } = await supabase
    .from("site_tutorials")
    .select("content")
    .eq("id", "default")
    .maybeSingle();

  if (error || !data || !data.content || typeof data.content !== "object") {
    return { tutorial: DEFAULT_GOLDSTREAM_TUTORIAL, source: "default" };
  }

  const sanitized = sanitizeTutorialContent(
    data.content as Partial<GoldstreamTutorial>
  );
  cachedTutorial = {
    data: sanitized,
    source: "supabase",
    expiresAt: Date.now() + 15_000,
  };
  return { tutorial: sanitized, source: "supabase" };
}

export async function saveGoldstreamTutorial(
  input: Partial<GoldstreamTutorial>
): Promise<
  { ok: true; tutorial: GoldstreamTutorial } | { ok: false; error: string }
> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      ok: false,
      error: "Supabase service role is not configured in environment variables.",
    };
  }

  const normalized = sanitizeTutorialContent(input);
  const { error } = await supabase.from("site_tutorials").upsert(
    {
      id: "default",
      content: normalized,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  if (error) {
    const needsSchema =
      error.message.includes("site_tutorials") ||
      error.message.toLowerCase().includes("does not exist");
    return {
      ok: false,
      error: needsSchema
        ? "Supabase table 'site_tutorials' was not found. Run the updated supabase/schema.sql (or Copy Fix SQL in Admin -> Users) in Supabase SQL Editor first."
        : error.message,
    };
  }

  cachedTutorial = {
    data: normalized,
    source: "supabase",
    expiresAt: Date.now() + 15_000,
  };
  return { ok: true, tutorial: normalized };
}
