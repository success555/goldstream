# Goldstream Environment Variables

Copy `env/.env.example` (or the root `.env.example`) into `.env.local` in the project root and populate your keys.

## Required / Optional Integrations

1. **Vidu S3-Editing API (`VIDU_API_KEY`, `VIDU_API_HOST`)**
   - Server-only key from `https://platform.vidu.com`.
2. **Clerk User Management (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `ADMIN_EMAILS`)**
   - Controls authentication, admin vs. regular user views, and post-login redirect to `/?tab=studio`.
   - Set `ADMIN_EMAILS` as a comma-separated list of admin email addresses (or set `publicMetadata.role = "admin"` in Clerk).
3. **Supabase Database & Storage (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)**
   - Stores profiles, paid subscriptions, uploaded subject/background assets, stream sessions, credit ledger, and Resend email logs.
4. **Resend Email Management (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`)**
   - Sends transactional welcome emails, session receipts, and low-credit alerts.
