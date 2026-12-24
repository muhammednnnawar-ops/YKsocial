<div align="center">

<img src="docs/readme/hero.svg" alt="Novel Social: one idea flying out to seven platforms" width="100%">

[![Website](https://img.shields.io/badge/website-social.novelallin.com-D94E2A?style=for-the-badge)](https://social.novelallin.com)
[![Download APK](https://img.shields.io/badge/android-download%20APK-0F766E?style=for-the-badge&logo=android&logoColor=white)](https://github.com/muhammednnnawar-ops/novel-social/releases/tag/latest-apk)

[![Deploy](https://github.com/muhammednnnawar-ops/novel-social/actions/workflows/deploy-hostarmada.yml/badge.svg)](https://github.com/muhammednnnawar-ops/novel-social/actions/workflows/deploy-hostarmada.yml)
[![APK](https://github.com/muhammednnnawar-ops/novel-social/actions/workflows/android-apk.yml/badge.svg)](https://github.com/muhammednnnawar-ops/novel-social/actions/workflows/android-apk.yml)

**Write once. Publish everywhere. Keep your copy-paste fingers for emergencies.**

[What is it?](#what-is-it) · [Features](#features) · [Run it](#run-it-locally) · [Deploy](#deploy) · [How it works](#how-it-works) · [FAQ](#faq) · [بالعربي](#بالعربي)

</div>

---

## What is it?

You have one great idea. You also have seven social platforms, each convinced it is the only one.

**Novel Social** is a studio for running all of them from one place: write, preview, approve, schedule, publish, and see exactly what happened. It speaks Arabic (right to left) and English (the other way), and runs on the web and on Android.

<details>
<summary><b>Pick your character</b> (click, this README has gameplay)</summary>

<br>

<details>
<summary>The agency with 14 clients and 1 laptop</summary>

> Give each client a **business workspace** with its own channels, calendar, inbox and media. Posting the bakery's croissants on the dentist's page is now much harder.

</details>

<details>
<summary>The 3 a.m. genius</summary>

> Write it now, **schedule it** for 9 a.m., go to sleep. The server checks for due posts every 60 seconds and does not need coffee.

</details>

<details>
<summary>The boss who wants to see it first</summary>

> Send posts for **approval**. Nothing goes out until someone says yes, and "I thought you approved it" leaves the company vocabulary.

</details>

<details>
<summary>The developer who scrolled past all of this</summary>

> Respect. [Your section is here](#run-it-locally).

</details>

</details>

## Features

| What you get | What it saves you from |
|---|---|
| **Composer** with live previews and per-platform character limits | Discovering X's 280-character limit the traditional way |
| **Channel picker** for every page and account | The wrong page. We do not talk about the wrong page |
| **Calendar and scheduler** | Alarms named "POST THE THING" |
| **A result for every channel**, with the reason when one fails | "It said published!" (it was not published) |
| **Safe retry** that only repeats failed channels | Posting the same offer three times with growing confidence |
| **Approval queue** | Typos with an audience |
| **Inbox** for messages collected through webhooks | Eleven open tabs |
| **Media library** with uploads | `final_v2_FINAL_real.png` |
| **AI writing help** with Gemini | The blinking cursor of doom |

### Who publishes how?

| | Platform | Publishing | Mood |
|:-:|---|---|---|
| <img src="docs/readme/icons/facebook.svg" alt="" width="28" height="28"> | **Facebook** | Direct, through the Meta Graph API | Remembers your birthday |
| <img src="docs/readme/icons/instagram.svg" alt="" width="28" height="28"> | **Instagram** | Direct (business accounts, image or video required) | "No picture, no entry" |
| <img src="docs/readme/icons/tiktok.svg" alt="" width="28" height="28"> | **TikTok** | Through your webhook (Make, Zapier, n8n) | Already dancing |
| <img src="docs/readme/icons/x.svg" alt="" width="28" height="28"> | **X** | Through your webhook (Make, Zapier, n8n) | Has 280 characters and opinions |
| <img src="docs/readme/icons/linkedin.svg" alt="" width="28" height="28"> | **LinkedIn** | Through your webhook (Make, Zapier, n8n) | Thrilled to announce this row |
| <img src="docs/readme/icons/youtube.svg" alt="" width="28" height="28"> | **YouTube** | Through your webhook (Make, Zapier, n8n) | Asks you to like and subscribe |
| <img src="docs/readme/icons/snapchat.svg" alt="" width="28" height="28"> | **Snapchat** | Through your webhook (Make, Zapier, n8n) | This joke disappears in 10 seconds |

> [!NOTE]
> You can link accounts on those five platforms with OAuth, but publishing to them needs a webhook URL on the channel. The app tells you so too.

## The life of a post

<img src="docs/readme/life-of-a-post.svg" alt="A post travels from draft to approval, scheduled, publishing and published" width="100%">

Some posts reach only part of their channels. They become **Partly published**, show you which channel said no and why, and wait for you to press publish again.

## Run it locally

**You need:** Node.js 22, MySQL, and about as much patience as it takes to boil an egg.

```bash
git clone https://github.com/muhammednnnawar-ops/novel-social.git
cd novel-social
npm install
cp .env.example .env     # then fill in the DB_ values
npm run build
npm start
```

Open **http://localhost:8080** and create an account. On an empty database, **the first account becomes the admin**, so be quick or have trustworthy roommates.

The tables create themselves. You are welcome.

<details>
<summary><b>What goes in <code>.env</code>?</b></summary>

<br>

| Keys | Needed? | What they do |
|---|---|---|
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` `DB_PASSWORD` | **Yes** | MySQL. Without it, the app is a very pretty screen |
| `APP_BASE_URL` | **In production** | The public address, used for sign-in returns and uploaded images |
| `JWT_SECRET` `TOKEN_ENCRYPTION_KEY` | Created for you | Sessions and stored tokens. Back them up and do not change them for fun: changing them signs people out or disconnects channels |
| `CRON_SECRET` | Optional | Lets an external cron job call the scheduler |
| `GOOGLE_*` | Optional | Google sign-in |
| `META_*` | Optional | Facebook sign-in, Facebook and Instagram channels |
| `TIKTOK_*` `X_*` `LINKEDIN_*` `YOUTUBE_*` `SNAPCHAT_*` | Optional | Linking those accounts |
| `GEMINI_API_KEY` | Optional | Real AI writing. Without it you get simple templates |

The full list is in [`.env.example`](.env.example).

</details>

<details>
<summary><b>MySQL 8.4 refuses to connect?</b></summary>

<br>

On the same computer it just works. If the dolphin lives on another server, it only talks over an encrypted line: set `DB_SSL=on` in `.env`.

</details>

<details>
<summary><b>Running the tests</b></summary>

<br>

The tests start the real server against fake platforms, so no actual followers are harmed. They do write to the database, so **use an empty, disposable one**:

```bash
TEST_DB_PORT=3308 TEST_DB_NAME=probe TEST_DB_USER=probe TEST_DB_PASSWORD=probe npm test
npm run typecheck
```

`npm run test:ui` takes the same settings and clicks through the real screens in Chrome or Edge.

</details>

## Android

Download the APK from [Releases](https://github.com/muhammednnnawar-ops/novel-social/releases/tag/latest-apk), allow installing from this source, done. The app offers new versions by itself, politely.

Running your own server? Set its address under **Channels** in the app.

<details>
<summary><b>Build it yourself</b></summary>

<br>

```bash
npm run android:sync
npm run android:open
```

The second command opens Android Studio, which is an excellent moment to boil that egg.

</details>

## Deploy

> [!WARNING]
> **Every push to `main` goes straight to the live website** and builds a new APK. `main` is not a place for experiments, feelings, or "just checking something". Use a branch.

<details>
<summary><b>cPanel hosting</b> (how the live site runs)</summary>

<br>

[`deploy-hostarmada.yml`](.github/workflows/deploy-hostarmada.yml) builds the app, uploads it and restarts it. It needs these repository secrets: `HOSTARMADA_HOST`, `HOSTARMADA_USER`, the SSH key used in the workflow, and optionally `HOSTARMADA_SSH_PORT` and `HOSTARMADA_APP_DIR`.

The server's `.env` and `uploads/` are never touched by a deploy.

</details>

<details>
<summary><b>Your own Ubuntu server</b></summary>

<br>

```bash
sudo git clone https://github.com/muhammednnnawar-ops/novel-social.git /var/www/yksocial
cd /var/www/yksocial
sudo bash deploy/vps-setup.sh social.yourdomain.com
```

The folder is called `yksocial` because that was the project's name in a previous life, and the scripts are sentimental. Install MySQL separately, fill in `/var/www/yksocial/.env`, then:

```bash
pm2 restart yksocial --update-env
```

</details>

## How it works

```mermaid
flowchart LR
    You([You, with an idea]) --> App[Web and Android app<br/>React + Capacitor]
    App --> API[Server<br/>Node + Express]
    API <--> DB[(MySQL)]
    Clock[[Scheduler<br/>every 60 seconds]] --> API
    API -->|direct| Meta[Facebook + Instagram]
    API -->|webhook| Auto[Make / Zapier / n8n]
    Auto --> Rest[TikTok, X, LinkedIn,<br/>YouTube, Snapchat]
    API -.->|help, I have no words| AI[Gemini]
```

<details>
<summary><b>Where things live</b></summary>

<br>

```text
novel-social/
├── server.js          The whole backend. Yes, one file. It has seen things
├── src/
│   ├── App.tsx        The conductor
│   ├── components/    The screens
│   ├── i18n/          Arabic and English
│   └── lib/           API calls, publishing messages, Android bridge
├── tests/             Real server, fake platforms
├── android/           The Android shell (Capacitor)
├── deploy/            Ubuntu server scripts
└── .github/workflows/ Robots that deploy and build the APK
```

</details>

## FAQ

<details>
<summary><b>Will it make me go viral?</b></summary>

> It will publish your post on time to the right place. The cat video is your responsibility.

</details>

<details>
<summary><b>Why did my post fail?</b></summary>

> Open the calendar, choose the list view, and read the line under the post. It names the channel and the reason. No tarot needed.

</details>

<details>
<summary><b>It says "No confirmation received". Now what?</b></summary>

> The platform went quiet before answering, so the post may already be live. Check the channel first, then retry. Schrödinger would have loved this feature.

</details>

<details>
<summary><b>Can I contribute?</b></summary>

> Yes. Make a branch, run the tests and the type check, open a pull request. Bonus points for commit messages better than "fix".

</details>

## بالعربي

<details>
<summary><b>اضغط هنا، الكلام بيمشي من اليمين</b></summary>

<div dir="rtl">

<br>

**Novel Social** استوديو بتدير منه كل حسابات السوشيال ميديا من مكان واحد: تكتب، تعاين، تاخد موافقة، تجدول، تنشر، وتعرف كل قناة حصل فيها إيه بالظبط.

- **اكتب مرة واحدة** وانشر على سبع منصات، بدل ما تعمل كوبي وبيست لحد ما صوابعك تستقيل.
- **لكل بيزنس مساحته**، فعرض الكشري ما ينزلش على صفحة دكتور الأسنان.
- **جدول ونام**، السيرفر صاحي ومش بيشرب قهوة.
- **لو قناة فشلت** هيقولك مين وليه، وإعادة المحاولة للي فشل بس.

النشر المباشر على فيسبوك وإنستجرام، وباقي المنصات عن طريق Webhook.

[افتح الموقع](https://social.novelallin.com) أو [حمّل تطبيق الأندرويد](https://github.com/muhammednnnawar-ops/novel-social/releases/tag/latest-apk).

</div>

</details>

---

<div align="center">

<img src="docs/readme/footer.svg" alt="A small post surfing on waves" width="100%">

Made by [Novel](https://novelallin.com). No social media managers were replaced, several were allowed to sleep.

</div>
