// The daily job against a local stand-in API: no key, no charge.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { authorized, dayKey, parseTopics, readSettings, runDaily, SettingsError, topicForDay } from "../lib/channel.ts";
import { startStub } from "./stub-api.mjs";

const NOW = new Date("2026-12-16T14:00:00Z");
const stubs: { close: () => Promise<void> }[] = [];
after(() => Promise.all(stubs.map((s) => s.close())));

async function stub(options = {}) {
  const s = await startStub(options);
  stubs.push(s);
  return s;
}

function settings(url: string, env: Record<string, string> = {}) {
  return readSettings({ ZEBRACAT_API_KEY: "sk-test-key", ZEBRACAT_BASE_URL: url, PLAN_WAIT_SECONDS: "10", ...env });
}

test("topics: one per line, blank lines and # comments skipped", () => {
  assert.deepEqual(parseTopics("# intro\n\nFirst topic\n  Second topic  \n#skip\n"), ["First topic", "Second topic"]);
});

test("each day takes the next topic and wraps around", () => {
  const topics = ["a", "b", "c"];
  const day = 24 * 60 * 60 * 1000;
  const seen = [0, 1, 2, 3].map((i) => topicForDay(topics, new Date(NOW.getTime() + i * day)));
  assert.equal(new Set(seen.slice(0, 3)).size, 3);
  assert.equal(seen[3], seen[0]);
  assert.throws(() => topicForDay([], NOW), SettingsError);
});

test("settings: defaults, and clear errors for missing or bad values", () => {
  const s = readSettings({ ZEBRACAT_API_KEY: "sk-x" });
  assert.equal(s.maxUsd, 0);
  assert.equal(s.seconds, 30);
  assert.equal(s.aspect, "vertical");
  assert.throws(() => readSettings({}), /ZEBRACAT_API_KEY is not set/);
  assert.throws(() => readSettings({ ZEBRACAT_API_KEY: "sk-x", MAX_USD: "-2" }), /MAX_USD must be a number/);
  assert.throws(() => readSettings({ ZEBRACAT_API_KEY: "sk-x", VIDEO_ASPECT: "portrait" }), /VIDEO_ASPECT/);
});

test("the cron route accepts only the CRON_SECRET bearer", () => {
  assert.equal(authorized("Bearer s3cret", "s3cret"), true);
  assert.equal(authorized("Bearer wrong!", "s3cret"), false);
  assert.equal(authorized(null, "s3cret"), false);
  assert.equal(authorized("Bearer ", ""), false);
  assert.equal(authorized("Bearer undefined", undefined), false);
});

test("MAX_USD 0 plans a narrated video and spends nothing", async () => {
  const api = await stub();
  const result = await runDaily(settings(api.url), "How bees make honey", NOW);
  assert.equal(result.status, "planned", result.message);
  assert.equal(result.priceUsd, "1.50");
  assert.match(result.editorUrl ?? "", /^https:\/\/studio\.zebracat\.ai\//);
  assert.equal(api.generates().length, 0);
  const create = api.calls.find((c) => c.method === "POST" && c.path.endsWith("/videos"));
  assert.deepEqual(create.body, {
    brief: "How bees make honey",
    input_kind: "idea",
    options: { seconds: 30, aspect: "vertical", audio_mode: "narration" },
    auto_generate: false,
  });
  assert.equal(create.idempotencyKey, dayKey("How bees make honey", NOW));
});

test("a price within MAX_USD starts the video once", async () => {
  const api = await stub();
  const result = await runDaily(settings(api.url, { MAX_USD: "2", VIDEO_LANGUAGE: "german" }), "Topic", NOW);
  assert.equal(result.status, "generating", result.message);
  const generates = api.generates();
  assert.equal(generates.length, 1);
  assert.deepEqual(generates[0].body, { rev: 1 });
  assert.equal(api.calls.find((c) => c.path.endsWith("/videos")).body.options.language, "german");
});

test("a second run the same day reuses the plan and does not generate again", async () => {
  const api = await stub();
  const first = await runDaily(settings(api.url, { MAX_USD: "2" }), "Topic", NOW);
  const second = await runDaily(settings(api.url, { MAX_USD: "2" }), "Topic", NOW);
  assert.equal(first.taskId, second.taskId);
  assert.equal(api.generates().length, 1);
});

test("over MAX_USD, unknown price or low balance: not generated", async () => {
  for (const [options, reason] of [
    [{ usd: "3.00" }, /over MAX_USD/],
    [{ usd: null }, /price is unknown/],
    [{ balance: 1 }, /balance does not cover/],
  ] as const) {
    const api = await stub(options);
    const result = await runDaily(settings(api.url, { MAX_USD: "2" }), "Topic", NOW);
    assert.equal(result.status, "not-generated");
    assert.match(result.message, reason);
    assert.equal(api.generates().length, 0);
  }
});

test("a plan with a question stops with needs-input", async () => {
  const api = await stub({ question: true });
  const result = await runDaily(settings(api.url, { MAX_USD: "2" }), "Topic", NOW);
  assert.equal(result.status, "needs-input");
  assert.equal(api.generates().length, 0);
});

test("dry_run answers an estimate and creates nothing", async () => {
  const api = await stub();
  const result = await runDaily(settings(api.url), "Topic", NOW, true);
  assert.equal(result.status, "estimated");
  assert.equal(result.priceUsd, "1.20");
  assert.equal(api.calls.length, 1);
});

test("a wrong key answers the authentication error", async () => {
  const api = await stub();
  const result = await runDaily(settings(api.url, { ZEBRACAT_API_KEY: "wrong" }), "Topic", NOW);
  assert.equal(result.status, "error");
  assert.equal(result.errorType, "authentication");
  assert.match(result.message, /401 authentication_failed/);
});
