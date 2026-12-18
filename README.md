# Goldstream

Responsive web and mobile application focused on **Camera &rarr; Image Real-Time Stream Editing** powered by the [Vidu S3-Editing API](https://platform.vidu.com/vidu-stream/doc), with **Clerk** authentication, **Supabase** Postgres & Storage, and **Resend** email notifications.

## Features

- **Responsive Web & Mobile UI**: Adaptive desktop studio (`1024px+`) and mobile-first experience (`360px+`) with bottom tab navigation and zero horizontal overflow.
- **Default Camera &rarr; Subject + Background Studio**: Captures the device's default camera (and optional mic), uploads target subject & background images (`reference_images`), swaps targets/backgrounds live over WebSocket, and generates a borderless `/obs/[liveId]` Browser Source link for OBS Studio.
- **Role-Based Views**:
  - **Admin Display**: Full access to **Overview**, **Live Studio**, **Pricing**, **API Docs**, **WebSocket Lab**, and stack status modal.
  - **User Display**: Post-login redirect straight to **Live Studio** (`/?tab=studio`) with **Live Studio** and **Pricing** views.
- **Paid Monthly Plans (No Free Tier)**: Standard (`$15/mo` &bull; `700 credits`), Premium (`$49/mo` &bull; `3,500 credits`), Ultimate (`$150/mo` &bull; `10,000 credits`).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `env/.env.example` (or `.env.example`) to `.env.local` and fill in your credentials (see `env/README.md`).
3. Run `supabase/schema.sql` in your Supabase SQL Editor.
4. Start locally:
   ```bash
   npm run typecheck
   npm run build
   npm run start
   ```

## Deploying to Vercel

1. Push this repository to GitHub/GitLab/Bitbucket.
2. Import the repository in **Vercel** (`Framework Preset: Next.js`).
3. Add all environment variables from `env/.env.example` in **Vercel &rarr; Project Settings &rarr; Environment Variables** (setting `NEXT_PUBLIC_APP_URL` to your `https://your-app.vercel.app` URL).
4. Deploy!
