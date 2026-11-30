
create table if not exists public.remindr_notification_log (
    id uuid primary key default gen_random_uuid(),

    reminder_id uuid not null
        references public.remindr_reminders(id)
        on delete cascade,

    user_id uuid not null
        references auth.users(id)
        on delete cascade,

    sent_at timestamptz not null default now(),

    unique (reminder_id, user_id)
);

alter table public.remindr_notification_log
enable row level security;

-- Kein direkter Zugriff durch normale App-Nutzer.
-- Die Edge Function verwendet den Service-Role-Key.

revoke all on public.remindr_notification_log
from anon, authenticated;

grant all on public.remindr_notification_log
to service_role;
