import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APIError, AuthenticationError, WaitTimeoutError, Zebracat } from "@zebracat/sdk";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEYS_URL = "https://studio.zebracat.ai/developers";
const ASPECTS = ["vertical", "horizontal", "square"];

export type Settings = {
  apiKey: string;
  maxUsd: number;
  seconds: number;
  aspect: string;
  language: string;
  mediaType: string;
  baseURL: string | undefined;
  planWaitMs: number;
};

export type RunResult = {
  status: "estimated" | "planned" | "generating" | "not-generated" | "needs-input" | "planning" | "error";
  message: string;
  topic?: string;
  taskId?: string;
  priceUsd?: string | null;
  credits?: number;
  editorUrl?: string | null;
  errorType?: string;
};

type Env = Record<string, string | undefined>;

export class SettingsError extends Error {}

/** One topic per line; blank lines and lines starting with # are skipped. */
export function parseTopics(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

export function readTopics(): string[] {
  return parseTopics(readFileSync(join(process.cwd(), "topics.txt"), "utf8"));
}

/** Each UTC day takes the next topic in the list; after the last one it starts again from the top. */
export function topicForDay(topics: string[], now: Date): string {
  if (topics.length === 0) throw new SettingsError("topics.txt has no topics: add one topic per line.");
  return topics[Math.floor(now.getTime() / DAY_MS) % topics.length];
}

function number(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = (env[name] ?? "").trim();
  if (raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new SettingsError(`${name} must be a number from ${min} to ${max}; it is "${raw}".`);
  }
  return value;
}

export function readSettings(env: Env): Settings {
  const apiKey = (env.ZEBRACAT_API_KEY ?? "").trim();
  if (!apiKey) throw new SettingsError(`ZEBRACAT_API_KEY is not set. Create a key at ${KEYS_URL} and add it in Vercel.`);
  const aspect = (env.VIDEO_ASPECT ?? "").trim() || "vertical";
  if (!ASPECTS.includes(aspect)) throw new SettingsError(`VIDEO_ASPECT must be vertical, horizontal or square; it is "${aspect}".`);
  return {
    apiKey,
    maxUsd: number(env, "MAX_USD", 0, 0, 1000),
    seconds: number(env, "VIDEO_SECONDS", 30, 5, 600),
    aspect,
    language: (env.VIDEO_LANGUAGE ?? "").trim(),
    mediaType: (env.MEDIA_TYPE ?? "").trim(),
    baseURL: (env.ZEBRACAT_BASE_URL ?? "").trim() || undefined,
    planWaitMs: number(env, "PLAN_WAIT_SECONDS", 240, 1, 280) * 1000,
  };
}

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". */
export function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The quote's price in cents, or null when it cannot be checked against a budget. */
export function knownCents(quote: { usd?: string | null; credits?: number }): number | null {
  if (quote.usd === null || quote.usd === undefined) return null;
  const cents = Math.round(Number(quote.usd) * 100);
  if (!Number.isFinite(cents) || (cents === 0 && (quote.credits ?? 0) > 0)) return null;
  return cents;
}

function createRequest(settings: Settings, topic: string) {
  const options: Record<string, unknown> = { seconds: settings.seconds, aspect: settings.aspect, audio_mode: "narration" };
  if (settings.language) options.language = settings.language;
  if (settings.mediaType) options.media_type = settings.mediaType;
  return { brief: topic, input_kind: "idea" as const, options };
}

/** The same day and topic give the same key, so a second run that day reuses the plan instead of making another. */
export function dayKey(topic: string, now: Date): string {
  const day = now.toISOString().slice(0, 10);
  return `faceless-${day}-${createHash("sha256").update(topic).digest("hex").slice(0, 16)}`;
}

/**
 * Plans today's video and, when MAX_USD allows its exact price, starts it. The render finishes in the user's
 * Zebracat account; this function does not wait for it.
 */
export async function runDaily(settings: Settings, topic: string, now: Date, dryRun = false): Promise<RunResult> {
  const client = new Zebracat({ apiKey: settings.apiKey, baseURL: settings.baseURL });
  try {
    if (dryRun) {
      const answer = await client.createVideo({ ...createRequest(settings, topic), dry_run: true });
      const quote = "dry_run" in answer ? answer.quote : null;
      return {
        status: "estimated",
        topic,
        priceUsd: quote?.usd ?? null,
        credits: quote?.credits,
        message: "Estimate only: nothing was created or spent.",
      };
    }

    const started = await client.createVideo(
      { ...createRequest(settings, topic), auto_generate: false },
      { idempotencyKey: dayKey(topic, now) },
    );
    if (!("task_id" in started)) throw new Error("The API answered a dry run to a request that was not one.");
    const taskId = started.task_id;
    let video;
    try {
      video = await client.waitForVideo(taskId, { timeoutMs: settings.planWaitMs });
    } catch (err) {
      if (err instanceof WaitTimeoutError) {
        return { status: "planning", topic, taskId, message: "The plan is still being written; it will be in your Zebracat account." };
      }
      throw err;
    }
    const base = { topic, taskId, editorUrl: video.editor_url };
    if (video.phase === "needs_input") {
      return { ...base, status: "needs-input", message: `The plan has a question: ${video.question?.question ?? "open the editor"}` };
    }
    if (video.phase !== "plan_ready") {
      return { ...base, status: "generating", message: `Today's video is already ${video.phase}.` };
    }

    const { rev } = await client.getVideoPlan(taskId);
    const quote = await client.quoteVideo(taskId);
    const priced = { ...base, priceUsd: quote.usd, credits: quote.credits };
    if (settings.maxUsd === 0) {
      return { ...priced, status: "planned", message: "MAX_USD is 0: the plan is ready in your Zebracat account and nothing was spent." };
    }
    const cents = knownCents(quote);
    let stop: string | undefined;
    if (cents === null) stop = "the dollar price is unknown, so it cannot be checked against MAX_USD";
    else if (!quote.sufficient) stop = `your API balance does not cover it; top up at ${KEYS_URL}`;
    else if (cents > Math.round(settings.maxUsd * 100)) stop = `$${quote.usd} is over MAX_USD ($${settings.maxUsd})`;
    if (stop) return { ...priced, status: "not-generated", message: `Not generated: ${stop}.` };

    // rev films exactly the plan priced above; the key makes a retry of this call safe.
    await client.generateVideo(taskId, { rev }, { idempotencyKey: `generate-${taskId}-${rev}` });
    return { ...priced, status: "generating", message: `Generating for $${quote.usd}. It will be in your Zebracat account when it is done.` };
  } catch (err) {
    if (err instanceof AuthenticationError) {
      return {
        status: "error",
        topic,
        errorType: "authentication",
        message: `Zebracat rejected the API key (401 authentication_failed). Check ZEBRACAT_API_KEY in Vercel, or create a key at ${KEYS_URL}.`,
      };
    }
    if (err instanceof APIError) {
      return { status: "error", topic, errorType: err.type ?? "api_error", message: `Zebracat API error: ${err.message}` };
    }
    throw err;
  }
}
