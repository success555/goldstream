-- ============================================================================
-- Goldstream Supabase Postgres Schema Blueprint
-- Stack: Clerk (Auth) + Supabase (Postgres & Storage) + Resend (Email) + Vidu S3
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Profiles (synced with Clerk users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text unique not null,
  email text unique not null,
  full_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'admin')),
  active_plan text not null default 'none' check (active_plan in ('none', 'standard', 'premium', 'ultimate')),
  credits_balance integer not null default 0 check (credits_balance >= 0),
  monthly_credit_allowance integer not null default 0,
  billing_cycle_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_clerk_user_id on public.profiles (clerk_user_id);
create index if not exists idx_profiles_email on public.profiles (email);

-- ----------------------------------------------------------------------------
-- 2. Subscriptions (Paid plans only: Standard $15, Premium $49, Ultimate $150)
-- ----------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tier text not null check (tier in ('standard', 'premium', 'ultimate')),
  price_usd_cents integer not null check (price_usd_cents > 0),
  credits_per_month integer not null check (credits_per_month > 0),
  status text not null default 'active' check (status in ('active', 'past_due', 'canceled')),
  external_customer_id text,
  external_subscription_id text,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_user_id on public.subscriptions (user_id);

-- ----------------------------------------------------------------------------
-- 3. Uploaded Assets (Subject & Background images stored in Supabase Storage)
-- ----------------------------------------------------------------------------
create table if not exists public.uploaded_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  asset_type text not null check (asset_type in ('subject', 'background')),
  storage_bucket text not null check (storage_bucket in ('goldstream-subjects', 'goldstream-backgrounds')),
  storage_path text not null,
  public_url text,
  mime_type text not null,
  width integer,
  height integer,
  size_bytes integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_uploaded_assets_user_id on public.uploaded_assets (user_id);

-- ----------------------------------------------------------------------------
-- 4. Stream Sessions (Vidu S3-Editing sessions & OBS Display Link metadata)
-- ----------------------------------------------------------------------------
create table if not exists public.stream_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  vidu_live_id text unique not null,
  model text not null default 'vidu-s3',
  output_mode text not null default 'subject_and_bg' check (output_mode in ('subject_and_bg', 'subject_only', 'background_only')),
  resolution text not null default '720p',
  prompt text,
  subject_asset_id uuid references public.uploaded_assets(id) on delete set null,
  background_asset_id uuid references public.uploaded_assets(id) on delete set null,
  obs_display_path text,
  rtc_provider text,
  rtc_channel_id text,
  rtc_render_uid text,
  status text not null default 'waiting' check (status in ('waiting', 'active', 'ended', 'failed')),
  duration_seconds integer not null default 0,
  credits_used numeric(10, 2) not null default 0,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_stream_sessions_user_id on public.stream_sessions (user_id);
create index if not exists idx_stream_sessions_vidu_live_id on public.stream_sessions (vidu_live_id);

-- ----------------------------------------------------------------------------
-- 5. Credit Ledger (Immutable log: 1 credit = 1 sec live stream editing)
-- ----------------------------------------------------------------------------
create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.stream_sessions(id) on delete set null,
  delta_credits integer not null,
  reason text not null check (reason in ('subscription_grant', 'stream_usage', 'admin_adjustment', 'refund')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_credit_ledger_user_id on public.credit_ledger (user_id);

-- ----------------------------------------------------------------------------
-- 6. Email Logs (Resend transactional email audit trail)
-- ----------------------------------------------------------------------------
create table if not exists public.email_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  recipient_email text not null,
  template text not null check (template in ('welcome', 'session_receipt', 'low_credits', 'plan_activated')),
  resend_message_id text,
  status text not null default 'sent' check (status in ('sent', 'failed')),
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_email_logs_user_id on public.email_logs (user_id);

-- ----------------------------------------------------------------------------
-- 7. Automatic updated_at trigger for profiles
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Row-Level Security (RLS) for ALL Goldstream Tables & Storage
-- Note: Server routes using SUPABASE_SERVICE_ROLE_KEY use service_role policies;
--       all direct anon/authenticated writes to billing, roles, logs, or RPCs are blocked.
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.uploaded_assets enable row level security;
alter table public.stream_sessions enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.email_logs enable row level security;

-- Profiles: users can view only their own profile; server service_role manages all rows
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using ((auth.jwt() ->> 'sub') = clerk_user_id);

drop policy if exists "Service role manages profiles" on public.profiles;
create policy "Service role manages profiles"
  on public.profiles for all
  to service_role
  using (true)
  with check (true);

-- Subscriptions: users can view only their own subscriptions
drop policy if exists "Users can view own subscriptions" on public.subscriptions;
create policy "Users can view own subscriptions"
  on public.subscriptions for select
  to authenticated
  using (
    user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Service role manages subscriptions" on public.subscriptions;
create policy "Service role manages subscriptions"
  on public.subscriptions for all
  to service_role
  using (true)
  with check (true);

-- Uploaded Assets: users can view or delete only their own assets
drop policy if exists "Users can view own assets" on public.uploaded_assets;
create policy "Users can view own assets"
  on public.uploaded_assets for select
  to authenticated
  using (
    user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Users can delete own assets" on public.uploaded_assets;
create policy "Users can delete own assets"
  on public.uploaded_assets for delete
  to authenticated
  using (
    user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Service role manages assets" on public.uploaded_assets;
create policy "Service role manages assets"
  on public.uploaded_assets for all
  to service_role
  using (true)
  with check (true);

-- Stream Sessions: users can view only their own sessions
drop policy if exists "Users can view own sessions" on public.stream_sessions;
create policy "Users can view own sessions"
  on public.stream_sessions for select
  to authenticated
  using (
    user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Service role manages sessions" on public.stream_sessions;
create policy "Service role manages sessions"
  on public.stream_sessions for all
  to service_role
  using (true)
  with check (true);

-- Credit Ledger: users can view only their own immutable credit entries
drop policy if exists "Users can view own credit ledger" on public.credit_ledger;
create policy "Users can view own credit ledger"
  on public.credit_ledger for select
  to authenticated
  using (
    user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Service role manages credit ledger" on public.credit_ledger;
create policy "Service role manages credit ledger"
  on public.credit_ledger for all
  to service_role
  using (true)
  with check (true);

-- Email Logs: users can view only their own email delivery logs
drop policy if exists "Users can view own email logs" on public.email_logs;
create policy "Users can view own email logs"
  on public.email_logs for select
  to authenticated
  using (
    user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Service role manages email logs" on public.email_logs;
create policy "Service role manages email logs"
  on public.email_logs for all
  to service_role
  using (true)
  with check (true);

-- ----------------------------------------------------------------------------
-- 9. Supabase Storage Buckets & Object RLS Policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('goldstream-subjects', 'goldstream-subjects', false),
  ('goldstream-backgrounds', 'goldstream-backgrounds', false)
on conflict (id) do nothing;

drop policy if exists "Users can access own Goldstream storage objects" on storage.objects;
create policy "Users can access own Goldstream storage objects"
  on storage.objects for select
  to authenticated
  using (
    bucket_id in ('goldstream-subjects', 'goldstream-backgrounds')
    and (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  );

drop policy if exists "Users can upload own Goldstream storage objects" on storage.objects;
create policy "Users can upload own Goldstream storage objects"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('goldstream-subjects', 'goldstream-backgrounds')
    and (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  );

drop policy if exists "Users can delete own Goldstream storage objects" on storage.objects;
create policy "Users can delete own Goldstream storage objects"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('goldstream-subjects', 'goldstream-backgrounds')
    and (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
  );


-- ----------------------------------------------------------------------------
-- 10. Dynamic Pricing Plans (Editable by Admin Only)
-- ----------------------------------------------------------------------------
create table if not exists public.pricing_plans (
  id text primary key check (id in ('standard', 'premium', 'ultimate')),
  sort_order integer not null default 0,
  name text not null,
  price_monthly numeric(10, 2) not null,
  credits integer not null,
  popular boolean not null default false,
  tagline text not null,
  features jsonb not null default '[]'::jsonb,
  bachs_product_id text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_pricing_plans_updated_at on public.pricing_plans;
create trigger trg_pricing_plans_updated_at
before update on public.pricing_plans
for each row execute function public.set_updated_at();

alter table public.pricing_plans enable row level security;

drop policy if exists "Anyone can view pricing plans" on public.pricing_plans;
create policy "Anyone can view pricing plans"
  on public.pricing_plans for select
  to anon, authenticated
  using (true);

drop policy if exists "Service role manages pricing plans" on public.pricing_plans;
create policy "Service role manages pricing plans"
  on public.pricing_plans for all
  to service_role
  using (true)
  with check (true);

insert into public.pricing_plans (id, sort_order, name, price_monthly, credits, popular, tagline, features)
values
  (
    'standard',
    1,
    'Standard',
    15.00,
    700,
    false,
    'For creators starting with live camera-to-image transformation.',
    '["700 credits / month (~11.7 mins live)", "1 credit = 1 second of live Gold stream Ai", "Device default camera & mic capture", "Up to 1080p real-time stream output", "Desktop Virtual Camera compatible (OBS)"]'::jsonb
  ),
  (
    'premium',
    2,
    'Premium',
    49.00,
    3500,
    true,
    'Balanced monthly allowance for regular live streams and calls.',
    '["3,500 credits / month (~58.3 mins live)", "1 credit = 1 second of live Gold stream Ai", "Zero-downtime target image & prompt swaps", "Full WebSocket control & API Docs access", "Desktop Virtual Camera compatible (OBS)"]'::jsonb
  ),
  (
    'ultimate',
    3,
    'Ultimate',
    150.00,
    10000,
    false,
    'High-volume monthly capacity for heavy daily broadcasting.',
    '["10,000 credits / month (~166.7 mins live)", "1 credit = 1 second of live Gold stream Ai", "Live session usage & duration telemetry", "Priority studio configuration & WSS lab", "Desktop Virtual Camera compatible (OBS)"]'::jsonb
  )
on conflict (id) do nothing;


-- ----------------------------------------------------------------------------
-- 11. Required Supabase Role Grants (Fixes 42501 permission denied for service_role)
-- ----------------------------------------------------------------------------
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all privileges on all tables in schema public to postgres, service_role;
grant all privileges on all sequences in schema public to postgres, service_role;
grant all privileges on all routines in schema public to postgres, service_role;

grant select on public.pricing_plans, public.site_tutorials to anon, authenticated;
grant select on public.profiles, public.subscriptions, public.uploaded_assets, public.stream_sessions, public.credit_ledger, public.email_logs to authenticated;
grant delete on public.uploaded_assets to authenticated;

alter default privileges in schema public grant all on tables to postgres, service_role;
alter default privileges in schema public grant all on sequences to postgres, service_role;
alter default privileges in schema public grant all on routines to postgres, service_role;


-- ----------------------------------------------------------------------------
-- 12. Atomic Credit Balance Adjustment & Idempotency Index
-- ----------------------------------------------------------------------------
create unique index if not exists idx_credit_ledger_unique_notes
  on public.credit_ledger (user_id, reason, notes)
  where notes is not null;

create or replace function public.apply_credit_adjustment(
  p_user_id uuid,
  p_delta integer,
  p_reason text,
  p_notes text,
  p_active_plan text default null,
  p_monthly_allowance integer default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_balance integer;
begin
  update public.profiles
  set
    credits_balance = credits_balance + p_delta,
    active_plan = coalesce(p_active_plan, active_plan),
    monthly_credit_allowance = coalesce(p_monthly_allowance, monthly_credit_allowance),
    updated_at = now()
  where id = p_user_id
    and (credits_balance + p_delta) >= 0
  returning credits_balance into v_new_balance;

  if not found then
    raise exception 'Insufficient credit balance or profile not found';
  end if;

  if p_delta <> 0 then
    insert into public.credit_ledger (user_id, delta_credits, reason, notes)
    values (p_user_id, p_delta, p_reason, p_notes);
  end if;

  return v_new_balance;
end;
$$;

revoke all on function public.apply_credit_adjustment(uuid, integer, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.apply_credit_adjustment(uuid, integer, text, text, text, integer) to service_role;


-- ----------------------------------------------------------------------------
-- 13. Editable User Tutorial & OBS Setup Guide (Admin Editable)
-- ----------------------------------------------------------------------------
create table if not exists public.site_tutorials (
  id text primary key default 'default',
  content jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_site_tutorials_updated_at on public.site_tutorials;
create trigger trg_site_tutorials_updated_at
before update on public.site_tutorials
for each row execute function public.set_updated_at();

alter table public.site_tutorials enable row level security;

drop policy if exists "Anyone can view site tutorials" on public.site_tutorials;
create policy "Anyone can view site tutorials"
  on public.site_tutorials for select
  to anon, authenticated
  using (true);

drop policy if exists "Service role manages site tutorials" on public.site_tutorials;
create policy "Service role manages site tutorials"
  on public.site_tutorials for all
  to service_role
  using (true)
  with check (true);

grant all privileges on table public.site_tutorials to postgres, service_role;
grant select on table public.site_tutorials to anon, authenticated;


-- ----------------------------------------------------------------------------
-- 14. Global Studio Defaults / Site Settings (Admin Editable)
-- ----------------------------------------------------------------------------
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_site_settings_updated_at on public.site_settings;
create trigger trg_site_settings_updated_at
before update on public.site_settings
for each row execute function public.set_updated_at();

alter table public.site_settings enable row level security;

drop policy if exists "Anyone can view site settings" on public.site_settings;
create policy "Anyone can view site settings"
  on public.site_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "Service role manages site settings" on public.site_settings;
create policy "Service role manages site settings"
  on public.site_settings for all
  to service_role
  using (true)
  with check (true);

grant all privileges on table public.site_settings to postgres, service_role;
grant select on table public.site_settings to anon, authenticated;


-- ----------------------------------------------------------------------------
-- 15. Referral Program (First Paid Subscription Only + Subscription-Gated Bonus)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists referral_code text unique,
  add column if not exists referred_by_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists referral_credits_locked integer not null default 0 check (referral_credits_locked >= 0);

create index if not exists idx_profiles_referral_code on public.profiles (referral_code);

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references public.profiles(id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles(id) on delete cascade,
  referral_code text not null,
  status text not null default 'signed_up' check (status in ('signed_up', 'rewarded', 'rejected')),
  plan_id text,
  reward_percent numeric(5, 2) not null default 0,
  reward_credits integer not null default 0,
  unlocked boolean not null default false,
  qualifying_payment_ref text,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz,
  unlocked_at timestamptz
);

create index if not exists idx_referrals_referrer_user_id on public.referrals (referrer_user_id);
create index if not exists idx_referrals_status on public.referrals (status);

alter table public.referrals enable row level security;

drop policy if exists "Users can view own referrals" on public.referrals;
create policy "Users can view own referrals"
  on public.referrals for select
  to authenticated
  using (
    referrer_user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
    or referred_user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  );

drop policy if exists "Service role manages referrals" on public.referrals;
create policy "Service role manages referrals"
  on public.referrals for all
  to service_role
  using (true)
  with check (true);

grant all privileges on table public.referrals to postgres, service_role;
grant select on table public.referrals to authenticated;


-- ----------------------------------------------------------------------------
-- 16. Payment Transactions History (Admin Only — Successful & Failed Payments)
-- ----------------------------------------------------------------------------
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  clerk_user_id text,
  user_email text,
  plan_id text not null,
  amount_cents integer not null default 0,
  currency text not null default 'USD',
  credits integer not null default 0,
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  event_type text not null,
  external_payment_id text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_transactions_status on public.payment_transactions (status);
create index if not exists idx_payment_transactions_created_at on public.payment_transactions (created_at desc);
create index if not exists idx_payment_transactions_clerk_user_id on public.payment_transactions (clerk_user_id);

drop trigger if exists trg_payment_transactions_updated_at on public.payment_transactions;
create trigger trg_payment_transactions_updated_at
before update on public.payment_transactions
for each row execute function public.set_updated_at();

alter table public.payment_transactions enable row level security;

drop policy if exists "Service role manages payment transactions" on public.payment_transactions;
create policy "Service role manages payment transactions"
  on public.payment_transactions for all
  to service_role
  using (true)
  with check (true);

grant all privileges on table public.payment_transactions to postgres, service_role;
revoke all on table public.payment_transactions from anon, authenticated;


-- ----------------------------------------------------------------------------
-- 17. Account Balance Freeze Support (Admin Control)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists balance_frozen boolean not null default false;

notify pgrst, 'reload schema';
