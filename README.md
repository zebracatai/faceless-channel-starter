# Faceless channel starter: a short AI video every day

A small Next.js app for faceless YouTube automation. You write a list of topics; once a day it takes the next one and has the [Zebracat](https://www.zebracat.ai/?utm_source=github&utm_medium=referral&utm_campaign=dev-listings) AI video generator API turn it into a narrated short video: script, footage, voice-over and captions. It deploys to Vercel in one click and runs on Vercel Cron, so there is no server to look after.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fzebracatai%2Ffaceless-channel-starter&project-name=faceless-channel&repository-name=faceless-channel&env=ZEBRACAT_API_KEY,CRON_SECRET&envDescription=Your%20Zebracat%20API%20key%20and%20any%20long%20random%20string%20for%20the%20daily%20job&envLink=https%3A%2F%2Fgithub.com%2Fzebracatai%2Ffaceless-channel-starter%23environment-variables)

- Spends nothing until you say so. With the default `MAX_USD=0` each day's video is planned and priced, and waits in your Zebracat account for you to read, change and make.
- Set `MAX_USD` and it makes the video when the price is at or under that amount.
- Vertical 9:16 by default, for YouTube Shorts, TikTok and Instagram Reels. Horizontal and square work too.
- Videos land in [Zebracat Studio](https://studio.zebracat.ai), where you can edit them and schedule posts to TikTok, Instagram and YouTube.

API reference: [docs.zebracat.ai](https://docs.zebracat.ai)

## Set it up

1. Create an API key at [studio.zebracat.ai/developers](https://studio.zebracat.ai/developers). API usage is paid from the API balance on that page.
2. Click **Deploy with Vercel** above. Vercel copies this repository to your GitHub account and asks for two values:
   - `ZEBRACAT_API_KEY`: the key from step 1.
   - `CRON_SECRET`: any long random string, for example the output of `openssl rand -hex 32`. Vercel sends it to the daily job so that nobody else can start it.
3. When the deploy finishes, open your new site. The page checks your setup and shows today's topic.
4. Edit `topics.txt` in your copy of the repository: one topic per line, lines starting with `#` are ignored. Each push redeploys the app.

The job runs every day at 14:00 UTC. To change the time, edit the `schedule` in `vercel.json` (cron syntax, UTC). The Vercel Hobby plan runs cron jobs at most once a day.

## Sign in

The app signs in with an API key only, `ZEBRACAT_API_KEY`: the daily job runs on a server, where nobody is there to sign in in a browser. The key spends your API dollar balance, not your plan's credits.

## Run it once by hand

Ask for an estimate. This creates nothing and costs nothing:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://<your-app>.vercel.app/api/cron?dry_run=1"
```

The answer has today's topic and the estimated price:

```text
{"status":"estimated","topic":"<today's topic>","priceUsd":"<price>","credits":<credits>,"message":"Estimate only: nothing was created or spent."}
```

Without `?dry_run=1` the same request runs today's job, exactly as the cron does. Running it twice on the same day reuses that day's plan, so it never makes the same video twice.

## Environment variables

| Name | Default | What it does |
|---|---|---|
| `ZEBRACAT_API_KEY` | required | Your API key from [studio.zebracat.ai/developers](https://studio.zebracat.ai/developers). |
| `CRON_SECRET` | required | Any long random string. The daily job answers only requests that send it. |
| `MAX_USD` | `0` | Spending limit per video in US dollars. `0` plans and prices each video and spends nothing. |
| `VIDEO_SECONDS` | `30` | Length of each video in seconds, from 5 to 600. |
| `VIDEO_ASPECT` | `vertical` | `vertical` (9:16), `horizontal` (16:9) or `square`. |
| `VIDEO_LANGUAGE` | empty | Language of the voice-over, by name, such as `spanish`. Empty: the language of your topic. |
| `MEDIA_TYPE` | empty | Kind of footage, such as `ai_video`, `stock` or `motion_graphics`. Empty: Zebracat picks one. |

Change them in Vercel under **Project > Settings > Environment Variables**, then redeploy.

## What a run answers

| `status` | Meaning |
|---|---|
| `planned` | The plan and its price are ready in your account; nothing was spent (`MAX_USD=0`). |
| `generating` | The price was within `MAX_USD` and the video is being made. It appears in Zebracat Studio when done. |
| `not-generated` | Not made, and nothing spent: the price was over `MAX_USD`, unknown, or above your balance. The message says which. |
| `needs-input` | Zebracat has a question about the topic. Answer it in the editor, or reword the topic. |
| `planning` | Planning took longer than one run may last. The plan finishes in your account; running the job by hand again the same day picks it up. |
| `estimated` | Answer to `?dry_run=1`. |
| `error` | The message says what went wrong. A wrong key answers `authentication`. |

The run logs are in Vercel under **Project > Logs**.

## Develop locally

Needs Node.js 22.18 or newer.

```bash
npm install
cp .env.example .env.local   # then fill in the two required values
npm run dev                  # http://localhost:3000
npm test                     # runs against a local stand-in API, nothing is spent
```

## More from Zebracat

- [video-action](https://github.com/zebracatai/video-action): the same API as a GitHub Action, for example a video for every release.
- [zebracat-node](https://github.com/zebracatai/zebracat-node) and [zebracat-python](https://github.com/zebracatai/zebracat-python): the SDKs.
- [api-examples](https://github.com/zebracatai/api-examples): small scripts for the API.

Questions: support@zebracat.ai

## License

MIT
