# YKsocial — Advanced Social Media Command Studio (Web + Android)

**YKsocial** is a bilingual (Arabic RTL / English LTR) social media management platform for **Facebook, Instagram, TikTok, X (Twitter), LinkedIn, and YouTube**, built to run both as a live Web Application and a native **Capacitor Android** app.

## Core Capabilities

- **Unified Command Center**: Real-time cross-channel KPIs (Total Audience, 30-Day Reach, Engagement Rate, Scheduled Queue, Unread Inbox), 6-platform channel health cards, approval queue, and live activity feed.
- **Multi-Platform Composer & Live Preview**: Publish or schedule to any combination of the 6 platforms simultaneously with real-time per-platform character limit validators, live platform preview cards, first-comment scheduling, media picker, and optimal posting time presets.
- **Bilingual Smart Copy Studio**: Generate Arabic, English, or Bilingual campaign copy, hooks, hashtags, and first comments tailored to your tone and selected platforms.
- **Interactive Content Calendar**: Monthly grid and agenda views with platform/status filters and click-to-schedule workflows.
- **Unified Social Inbox**: Triage comments, DMs, mentions, and reviews across all 6 channels with sentiment tags, search, and quick canned replies.
- **Advanced Analytics & CSV Export**: Reach velocity trends, platform comparison breakdown, best posting times heatmap, top posts leaderboard, and one-click CSV report export.
- **Media Library & Team Approvals**: Organized visual asset folders, collaborator role management (`Admin`, `Editor`, `Approver`, `Analyst`), and post approval workflow.
- **Bilingual AR/EN & Light/Dark Themes**: Instant RTL/LTR layout switching and adaptive light/dark studio themes.

## Local Development

```bash
npm install
npm run build
npm start
```

The app runs on `http://localhost:8080`.

## Building the Native Android App (Capacitor)

The native Android Gradle project is pre-configured in [`android/`](./android/) with `@capacitor/android`, `@capacitor/app`, `@capacitor/haptics`, and `@capacitor/status-bar`.

1. Point the Android build to your live backend URL (optional if using API routes from the APK):
   ```bash
   VITE_API_BASE_URL=https://YOUR_LIVE_URL npm run build
   npx cap sync android
   ```
2. Open in Android Studio to generate a signed APK or Android App Bundle (AAB):
   ```bash
   npx cap open android
   ```
   Or build a debug APK via Gradle (requires Android SDK installed locally):
   ```bash
   cd android && ./gradlew assembleDebug
   ```
