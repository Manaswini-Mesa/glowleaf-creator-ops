-- Temporary AI failures (quota, overload) are retried on later scheduler runs before escalating.
alter table glowleaf.messages add column if not exists ai_attempts integer not null default 0;
create index if not exists messages_retry_idx on glowleaf.messages(processing_status, direction) where processing_status = 'NEW';
