# YKsocial — Multi-Business Social Media Command Studio (Web + Android)

**YKsocial** is a bilingual (Arabic RTL / English LTR) multi-business social media management platform for **Facebook, Instagram, TikTok, X (Twitter), LinkedIn, and YouTube**, running on Web, Self-Hosted VPS, and native **Capacitor Android (APK)**.

## Key Features

- **Multi-Business Workspaces**: Manage unlimited brands or client businesses — each with isolated social accounts, posts, calendar, inbox, analytics, media library, and team roles, plus an instant topbar switcher.
- **6-Platform Composer & Live Preview**: Publish/schedule to Facebook, Instagram, TikTok, X, LinkedIn, and YouTube simultaneously with per-platform character limits, live platform card previews, first comments, and optimal time presets.
- **Gemini AI Studio & Smart Inbox Replies**: Generate Arabic, English, or Bilingual posts and 1-click contextual inbox replies (powered by `GEMINI_API_KEY` with an automatic built-in fallback engine).
- **Official OAuth 2.0 & Webhook Dispatch**: Server-side AES-256-GCM encrypted token storage (`/oauthTokens`), OAuth start/callback routes for all 6 networks, incoming webhook receiver (`/api/webhooks/:platform`), and live HTTPS webhook dispatch on publish (compatible with Make, n8n, Zapier, or direct APIs).
- **Background Auto-Publish Scheduler**: Automatic 60-second worker loop on self-hosted servers + `POST /api/cron/publish-due` for external cron/Cloud Scheduler.
- **Device Image Upload**: Upload JPG/PNG/WebP/GIF visuals directly from desktop or mobile into `/uploads` and the Media Library.
- **Automated Android APK Builds**: GitHub Actions (`.github/workflows/android-apk.yml`) compiles and publishes a ready-to-install `YKsocial.apk` on every push to `main`.

---

## 1. Download & Use the Android APK

1. Open the repository's **Releases** tab on GitHub (`latest-apk`) and download **`YKsocial.apk`**.
2. Install on your Android phone (allow "Install unknown apps" if prompted).
3. Inside the app, open **Channels & OAuth -> Custom Server URL** to keep the cloud host OR switch to your own VPS domain (e.g. `https://social.yourdomain.com`) anytime.

---

## 2. Connect GitHub to Your Own VPS Server (Auto-Deploy)

### Step A — Initial Server Setup (Ubuntu 22.04 / 24.04)
SSH into your VPS and run:
```bash
git clone https://github.com/muhammednnnawar-ops/YKsocial.git /var/www/yksocial
cd /var/www/yksocial
sudo bash deploy/vps-setup.sh social.yourdomain.com
```
Then edit `/var/www/yksocial/.env` (from `.env.example`) to add:
- `FIREBASE_SERVICE_ACCOUNT_PATH` (Service Account JSON from Firebase Console)
- `GEMINI_API_KEY` (for Gemini AI copy & reply suggestions)
- Platform OAuth keys (`META_APP_ID`, `TIKTOK_CLIENT_KEY`, `X_CLIENT_ID`, `LINKEDIN_CLIENT_ID`, `YOUTUBE_CLIENT_ID`, etc.)
- `TOKEN_ENCRYPTION_KEY` & `CRON_SECRET`

Restart PM2:
```bash
pm2 restart yksocial --update-env
```

### Step B — Automatic Deploy on Every `git push`
In GitHub -> **Settings -> Secrets and variables -> Actions**, add these Repository Secrets:
- `VPS_HOST`: Your server IP or domain
- `VPS_USER`: SSH username (e.g. `root` or `ubuntu`)
- `VPS_SSH_KEY`: Private SSH key whose public key is in `~/.ssh/authorized_keys` on your VPS
- `VPS_PORT`: `22` (optional)

Optionally add Repository Variable `API_BASE_URL` = `https://social.yourdomain.com` so future Android APK builds automatically default to your VPS!

Every push to `main` will then automatically run `.github/workflows/deploy-vps.yml` and update your live server with zero manual SSH steps.
