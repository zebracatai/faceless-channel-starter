import { readSettings, readTopics, SettingsError, topicForDay } from "@/lib/channel";

export const dynamic = "force-dynamic";

const SITE = "https://www.zebracat.ai/?utm_source=faceless-channel-starter&utm_medium=referral&utm_campaign=dev-listings";

function Check({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return <span className={ok ? "ok" : "missing"}>{ok ? yes : no}</span>;
}

function topicsLine(): { ok: boolean; text: string } {
  try {
    const topics = readTopics();
    if (topics.length === 0) return { ok: false, text: "topics.txt is empty: add one topic per line" };
    return { ok: true, text: `${topics.length} in topics.txt. Today: ${topicForDay(topics, new Date())}` };
  } catch (err) {
    return { ok: false, text: err instanceof Error ? err.message : String(err) };
  }
}

function spendingLine(): { ok: boolean; text: string } {
  try {
    // The key is checked on its own line above; any placeholder lets the other settings be read.
    const settings = readSettings({ ...process.env, ZEBRACAT_API_KEY: "placeholder" });
    if (settings.maxUsd === 0) {
      return { ok: true, text: "Plan only: each day's plan and price wait in your Zebracat account and nothing is spent (MAX_USD is 0)." };
    }
    return { ok: true, text: `Makes each day's video when its price is at or under $${settings.maxUsd} (MAX_USD).` };
  } catch (err) {
    if (err instanceof SettingsError) return { ok: false, text: err.message };
    throw err;
  }
}

export default function Home() {
  const hasKey = Boolean(process.env.ZEBRACAT_API_KEY?.trim());
  const hasSecret = Boolean(process.env.CRON_SECRET?.trim());
  const topics = topicsLine();
  const spending = spendingLine();

  return (
    <main>
      <h1>Your faceless channel</h1>
      <p className="lead">
        Once a day at 14:00 UTC this app takes the next topic from <code>topics.txt</code> and has{" "}
        <a href={SITE}>Zebracat</a> plan a short narrated video about it: script, footage, voice-over and captions.
      </p>

      <dl>
        <dt>API key</dt>
        <dd>
          <Check ok={hasKey} yes="Set" no="Missing: add ZEBRACAT_API_KEY in Vercel, then redeploy" />
        </dd>
        <dt>Cron secret</dt>
        <dd>
          <Check ok={hasSecret} yes="Set" no="Missing: add CRON_SECRET in Vercel, then redeploy" />
        </dd>
        <dt>Topics</dt>
        <dd className={topics.ok ? undefined : "missing"}>{topics.text}</dd>
        <dt>Spending</dt>
        <dd className={spending.ok ? undefined : "missing"}>{spending.text}</dd>
      </dl>

      <p>
        Your videos appear in <a href="https://studio.zebracat.ai">Zebracat Studio</a>, where you can edit them and
        schedule posts to TikTok, Instagram and YouTube. Setup steps are in the README; the API is documented at{" "}
        <a href="https://docs.zebracat.ai">docs.zebracat.ai</a>.
      </p>
      <footer>
        <p>
          Built with the <a href={SITE}>Zebracat</a> AI video generator API.
        </p>
      </footer>
    </main>
  );
}
