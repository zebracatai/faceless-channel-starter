// A local stand-in for the Zebracat public API, so the tests run without a key or a charge. Bodies come from
// test/fixtures, shaped like the real API's answers. Every call is recorded so a test can prove Generate was or was
// not requested.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const PREFIX = "/api/v1/public";

function fixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
}

/** Options: usd (string or null), credits, balance, question (the plan stops with a question). */
export async function startStub({ usd = "1.50", credits = 150, balance = 20, question = false } = {}) {
  const calls = [];
  const tasks = new Map(); // task_id -> { phase, reads }
  const keys = new Map(); // Idempotency-Key -> task_id

  const quote = (basis) => ({
    ...fixture("quote"),
    usd,
    credits,
    basis,
    available: balance,
    sufficient: usd !== null && Number(usd) <= balance,
  });

  const view = (taskId, host) => {
    const task = tasks.get(taskId);
    const answer = { ...fixture("task_view"), task_id: taskId, phase: task.phase, poll_after_s: null };
    // poll_after_s is null once the video stops changing on its own: that ends the SDK's wait.
    if (task.phase === "planning" || task.phase === "generating") Object.assign(answer, { status: "processing", poll_after_s: 1 });
    if (task.phase === "plan_ready") answer.status = "pending";
    if (task.phase === "needs_input") {
      answer.status = "pending";
      answer.question = { id: "q1", question: "Which product should the video show?", options: [] };
    }
    if (task.phase === "completed") {
      answer.status = "completed";
      answer.video_url = `http://${host}/files/video.mp4`;
    }
    return answer;
  };

  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const path = new URL(req.url, "http://stub").pathname;
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method, path, body, idempotencyKey: req.headers["idempotency-key"] });
      const send = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      if (!String(req.headers["x-api-key"] ?? "").startsWith("sk-")) return send(401, fixture("error_401"));

      if (req.method === "POST" && path === `${PREFIX}/videos` && body?.dry_run) return send(200, fixture("dry_run"));
      if (req.method === "POST" && path === `${PREFIX}/videos`) {
        const key = req.headers["idempotency-key"];
        let taskId = key && keys.get(key);
        if (!taskId) {
          taskId = `${tasks.size + 1}`.padStart(32, "0");
          tasks.set(taskId, { phase: "planning", reads: 0 });
          if (key) keys.set(key, taskId);
        }
        return send(202, { ...view(taskId, req.headers.host), status: "pending" });
      }
      const [taskId, sub = ""] = path.startsWith(`${PREFIX}/videos/`) ? path.slice(`${PREFIX}/videos/`.length).split("/") : [];
      const task = tasks.get(taskId);
      if (!task) return send(404, fixture("error_404"));

      if (req.method === "GET" && sub === "") {
        // Each read moves a running video one step on.
        task.reads += 1;
        if (task.phase === "planning" && task.reads >= 2) task.phase = question ? "needs_input" : "plan_ready";
        else if (task.phase === "generating" && task.reads >= 2) task.phase = "completed";
        return send(200, view(taskId, req.headers.host));
      }
      if (req.method === "GET" && sub === "plan") return send(200, { ...fixture("plan"), task_id: taskId });
      if (req.method === "GET" && sub === "quote") return send(200, quote("plan"));
      if (req.method === "POST" && sub === "generate") {
        if (!quote("plan").sufficient) return send(402, fixture("error_402"));
        if (task.phase === "plan_ready") Object.assign(task, { phase: "generating", reads: 0 });
        return send(202, view(taskId, req.headers.host));
      }
      return send(404, fixture("error_404"));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    calls,
    generates: () => calls.filter((c) => c.method === "POST" && c.path.endsWith("/generate")),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
