-- Glowleaf Creator Operations: core schema.
-- Everything lives in its own schema so it can share a Supabase project safely.
-- RLS is enabled on every table with NO policies: the anon/authenticated
-- PostgREST roles can read nothing. The app talks to Postgres server-side only.

create schema if not exists glowleaf;

create table if not exists glowleaf.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- One row per uploaded workbook (valid or not). An outreach "batch".
create table if not exists glowleaf.batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_size integer not null,
  status text not null check (status in ('INVALID','VALIDATED','PROCESSING','COMPLETED','CANCELLED')),
  mode text not null default 'simulation' check (mode in ('simulation','live')),
  validation jsonb not null default '{}'::jsonb,
  parsed jsonb,
  started_at timestamptz,
  deadline_at timestamptz,
  completed_at timestamptz,
  summary_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists batches_status_idx on glowleaf.batches(status);

create table if not exists glowleaf.creators (
  id uuid primary key default gen_random_uuid(),
  creator_id text not null unique,
  name text not null,
  email text not null,
  niche text,
  standard_fee numeric(12,2) not null check (standard_fee > 0),
  max_fee numeric(12,2) not null,
  opted_out boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creators_fee_order check (max_fee >= standard_fee)
);
create unique index if not exists creators_email_uq on glowleaf.creators (lower(email));

create table if not exists glowleaf.campaigns (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references glowleaf.batches(id) on delete restrict,
  campaign_name text not null,
  product text,
  campaign_status text not null default 'PROCESSING' check (campaign_status in ('PROCESSING','COMPLETED')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create unique index if not exists campaigns_name_uq on glowleaf.campaigns (lower(campaign_name));

create table if not exists glowleaf.invitations (
  id uuid primary key default gen_random_uuid(),
  invite_id text not null unique,
  batch_id uuid not null references glowleaf.batches(id) on delete restrict,
  campaign_id uuid not null references glowleaf.campaigns(id) on delete restrict,
  creator_id uuid not null references glowleaf.creators(id) on delete restrict,
  deliverables text not null,
  post_deadline date not null,
  manager_email text not null,
  -- Fee snapshots: frozen at outreach start. Roster edits never change these.
  standard_fee_snapshot numeric(12,2) not null,
  max_fee_snapshot numeric(12,2) not null,
  offer_fee numeric(12,2) not null,
  offer_kind text not null default 'STANDARD' check (offer_kind in ('STANDARD','AGREED_COUNTER','MAX_COUNTER','MANAGER_TERMS')),
  proposed_fee numeric(12,2),
  agreed_fee numeric(12,2),
  max_counter_sent boolean not null default false,
  approved_conditions text[] not null default '{}',
  current_status text not null default 'VALIDATED' check (current_status in
    ('VALIDATED','OUTREACH_SENT','AWAITING_REPLY','REMINDER_SENT','NEGOTIATING','CLARIFICATION_SENT','MANAGER_REVIEW','FINALIZED')),
  final_status text check (final_status in ('CONFIRMED','DECLINED','NO_RESPONSE','ESCALATED')),
  gmail_thread_id text,
  reminder_count integer not null default 0,
  clarification_count integer not null default 0,
  negotiation_attempt_count integer not null default 0,
  initial_email_sent_at timestamptz,
  last_response_at timestamptz,
  last_communication_at timestamptz,
  next_action text,
  next_action_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Hard business invariants, enforced by the database as a last line of defence.
  constraint inv_snapshot_order check (max_fee_snapshot >= standard_fee_snapshot),
  constraint inv_offer_within_max check (offer_fee <= max_fee_snapshot),
  constraint inv_agreed_within_max check (agreed_fee is null or agreed_fee <= max_fee_snapshot),
  constraint inv_confirmed_has_fee check (final_status is distinct from 'CONFIRMED' or agreed_fee is not null),
  constraint inv_max_one_reminder check (reminder_count <= 1),
  constraint inv_max_one_clarification check (clarification_count <= 1)
);
create index if not exists invitations_batch_idx on glowleaf.invitations(batch_id);
create index if not exists invitations_campaign_idx on glowleaf.invitations(campaign_id);
create index if not exists invitations_creator_idx on glowleaf.invitations(creator_id);
create index if not exists invitations_thread_idx on glowleaf.invitations(gmail_thread_id);
create index if not exists invitations_status_idx on glowleaf.invitations(current_status, final_status);

create table if not exists glowleaf.messages (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid references glowleaf.invitations(id) on delete restrict,
  batch_id uuid references glowleaf.batches(id) on delete restrict,
  gmail_message_id text unique,
  gmail_thread_id text,
  rfc_message_id text,
  job_key text unique,
  direction text not null check (direction in ('OUTBOUND','INBOUND')),
  kind text not null,
  sender text not null,
  recipient text not null,
  subject text not null,
  body text not null,
  simulated boolean not null default false,
  received_at timestamptz,
  sent_at timestamptz,
  processing_status text not null default 'NEW' check (processing_status in
    ('NEW','SENT','PROCESSED','UNMATCHED','LATE_REVIEW','HELD_FOR_MANAGER','FAILED','IGNORED','RESOLVED')),
  ai_source text,
  ai_result jsonb,
  ai_error text,
  decision text,
  created_at timestamptz not null default now()
);
create index if not exists messages_invitation_idx on glowleaf.messages(invitation_id, created_at);
create index if not exists messages_thread_idx on glowleaf.messages(gmail_thread_id);
create index if not exists messages_status_idx on glowleaf.messages(processing_status);

create table if not exists glowleaf.negotiation_logs (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references glowleaf.invitations(id) on delete restrict,
  message_id uuid references glowleaf.messages(id),
  original_fee numeric(12,2) not null,
  requested_fee numeric(12,2),
  counteroffer_fee numeric(12,2),
  agreed_fee numeric(12,2),
  decision text not null,
  explanation text not null,
  created_at timestamptz not null default now()
);
create index if not exists negotiation_logs_inv_idx on glowleaf.negotiation_logs(invitation_id, created_at);

create table if not exists glowleaf.escalations (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references glowleaf.invitations(id) on delete restrict,
  message_id uuid references glowleaf.messages(id),
  escalation_type text not null,
  reason text not null,
  requested_conditions text[] not null default '{}',
  proposed_fee numeric(12,2),
  creator_message text not null,
  manager_email text not null,
  escalation_status text not null default 'PENDING' check (escalation_status in ('PENDING','RESOLVED','EXPIRED')),
  manager_decision text check (manager_decision in ('APPROVE_CONDITION','REJECT_CONDITION','REVISED_TERMS','DECLINE')),
  manager_fee numeric(12,2),
  manager_notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists escalations_status_idx on glowleaf.escalations(escalation_status);
create unique index if not exists escalations_one_pending_uq on glowleaf.escalations(invitation_id) where escalation_status = 'PENDING';

create table if not exists glowleaf.suppression_list (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  creator_id text,
  reason text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists suppression_email_uq on glowleaf.suppression_list (lower(email));

create table if not exists glowleaf.workflow_events (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid references glowleaf.invitations(id) on delete restrict,
  batch_id uuid references glowleaf.batches(id) on delete restrict,
  event_type text not null,
  previous_status text,
  new_status text,
  details jsonb not null default '{}'::jsonb,
  simulated boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists workflow_events_inv_idx on glowleaf.workflow_events(invitation_id, created_at);
create index if not exists workflow_events_created_idx on glowleaf.workflow_events(created_at desc);

-- Persistent job queue: every outbound email and every timed step is a row here.
create table if not exists glowleaf.email_jobs (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid references glowleaf.invitations(id) on delete restrict,
  batch_id uuid references glowleaf.batches(id) on delete restrict,
  job_type text not null check (job_type in ('INITIAL','REMINDER','REPLY','ESCALATION_NOTICE','SUMMARY','DEADLINE')),
  payload jsonb not null default '{}'::jsonb,
  scheduled_at timestamptz not null default now(),
  executed_at timestamptz,
  locked_at timestamptz,
  status text not null default 'PENDING' check (status in ('PENDING','RUNNING','DONE','FAILED','CANCELLED','SKIPPED','SUPPRESSED')),
  retry_count integer not null default 0,
  idempotency_key text not null unique,
  error_message text,
  created_at timestamptz not null default now()
);
create index if not exists email_jobs_due_idx on glowleaf.email_jobs(status, scheduled_at);
create index if not exists email_jobs_inv_idx on glowleaf.email_jobs(invitation_id);

create table if not exists glowleaf.reports (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null unique references glowleaf.batches(id) on delete restrict,
  subject text not null,
  body text not null,
  recipients text[] not null,
  trigger text not null,
  message_id uuid references glowleaf.messages(id),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table if not exists glowleaf.oauth_tokens (
  provider text primary key,
  account_email text,
  refresh_token_enc text,
  access_token text,
  expires_at timestamptz,
  scopes text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists glowleaf.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);

alter table glowleaf.app_settings enable row level security;
alter table glowleaf.batches enable row level security;
alter table glowleaf.creators enable row level security;
alter table glowleaf.campaigns enable row level security;
alter table glowleaf.invitations enable row level security;
alter table glowleaf.messages enable row level security;
alter table glowleaf.negotiation_logs enable row level security;
alter table glowleaf.escalations enable row level security;
alter table glowleaf.suppression_list enable row level security;
alter table glowleaf.workflow_events enable row level security;
alter table glowleaf.email_jobs enable row level security;
alter table glowleaf.reports enable row level security;
alter table glowleaf.oauth_tokens enable row level security;
alter table glowleaf.rate_limits enable row level security;
