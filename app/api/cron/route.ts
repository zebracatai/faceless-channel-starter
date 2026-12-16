import { authorized, readSettings, readTopics, runDaily, SettingsError, topicForDay } from "@/lib/channel";

// Planning a video takes a minute or two; this is the longest a Vercel Hobby function may run.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET) {
    return Response.json({ status: "error", message: "CRON_SECRET is not set. Add it in Vercel, then redeploy." }, { status: 500 });
  }
  if (!authorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ status: "error", message: "Send Authorization: Bearer <CRON_SECRET>." }, { status: 401 });
  }
  try {
    const now = new Date();
    const settings = readSettings(process.env);
    const topic = topicForDay(readTopics(), now);
    const dryRun = new URL(request.url).searchParams.get("dry_run") === "1";
    const result = await runDaily(settings, topic, now, dryRun);
    console.log(JSON.stringify(result));
    return Response.json(result, { status: result.status === "error" ? 502 : 200 });
  } catch (err) {
    if (err instanceof SettingsError) return Response.json({ status: "error", message: err.message }, { status: 500 });
    throw err;
  }
}
