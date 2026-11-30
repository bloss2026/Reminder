
-- =========================================================
-- REMINDR – Supabase Database Schema
-- Version: 1.0
-- Bestehende Tabellen bleiben unangetastet.
-- =========================================================

create extension if not exists pgcrypto;

-- =========================================================
-- 1. BENUTZERPROFILE
-- =========================================================

create table if not exists public.profiles (
    id uuid primary key
        references auth.users(id) on delete cascade,

    email text,

    created_at timestamptz not null default now()
);

alter table public.profiles
enable row level security;

drop policy if exists "profiles_select_own"
on public.profiles;

create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using (id = auth.uid());

drop policy if exists "profiles_insert_own"
on public.profiles;

create policy "profiles_insert_own"
on public.profiles
for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "profiles_update_own"
on public.profiles;

create policy "profiles_update_own"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

grant select, insert, update
on public.profiles
to authenticated;


-- =========================================================
-- 2. REMINDR ERINNERUNGEN
-- =========================================================

create table if not exists public.remindr_reminders (
    id uuid primary key default gen_random_uuid(),

    owner_id uuid not null
        references auth.users(id) on delete cascade,

    recipient_id uuid
        references auth.users(id) on delete set null,

    title text not null
        check (char_length(trim(title)) between 1 and 200),

    description text not null default '',

    due_at timestamptz,

    category text not null default 'personal'
        check (category in (
            'personal',
            'work',
            'health',
            'family',
            'shopping',
            'other'
        )),

    priority text not null default 'medium'
        check (priority in ('low', 'medium', 'high')),

    repeat_rule text not null default 'none'
        check (repeat_rule in (
            'none',
            'daily',
            'weekly',
            'monthly',
            'yearly'
        )),

    reminder_type text not null default 'personal'
        check (reminder_type in ('personal', 'shared')),

    completed boolean not null default false,

    completed_at timestamptz,

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now()
);

-- Indizes
create index if not exists idx_remindr_owner
on public.remindr_reminders(owner_id);

create index if not exists idx_remindr_recipient
on public.remindr_reminders(recipient_id);

create index if not exists idx_remindr_due
on public.remindr_reminders(due_at);

create index if not exists idx_remindr_owner_due
on public.remindr_reminders(owner_id, due_at);

create index if not exists idx_remindr_recipient_due
on public.remindr_reminders(recipient_id, due_at);

create index if not exists idx_remindr_updated
on public.remindr_reminders(updated_at);


-- =========================================================
-- 3. PUSH-BENACHRICHTIGUNGEN
-- =========================================================

create table if not exists public.remindr_push_subscriptions (
    id uuid primary key default gen_random_uuid(),

    user_id uuid not null
        references auth.users(id) on delete cascade,

    endpoint text not null unique,

    p256dh text not null,

    auth text not null,

    user_agent text,

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now()
);

create index if not exists idx_remindr_push_user
on public.remindr_push_subscriptions(user_id);


-- =========================================================
-- 4. AUSGEBLENDETE GETEILTE ERINNERUNGEN
-- =========================================================

create table if not exists public.remindr_reminder_dismissals (
    reminder_id uuid not null
        references public.remindr_reminders(id) on delete cascade,

    user_id uuid not null
        references auth.users(id) on delete cascade,

    created_at timestamptz not null default now(),

    primary key (reminder_id, user_id)
);


-- =========================================================
-- 5. ROW LEVEL SECURITY AKTIVIEREN
-- =========================================================

alter table public.remindr_reminders
enable row level security;

alter table public.remindr_push_subscriptions
enable row level security;

alter table public.remindr_reminder_dismissals
enable row level security;


-- =========================================================
-- 6. ERINNERUNGEN – RLS POLICIES
-- =========================================================

drop policy if exists "remindr_select_reminders"
on public.remindr_reminders;

create policy "remindr_select_reminders"
on public.remindr_reminders
for select
to authenticated
using (
    owner_id = auth.uid()
    or (
        recipient_id = auth.uid()
        and reminder_type = 'shared'
    )
);


drop policy if exists "remindr_insert_reminders"
on public.remindr_reminders;

create policy "remindr_insert_reminders"
on public.remindr_reminders
for insert
to authenticated
with check (
    owner_id = auth.uid()
);


drop policy if exists "remindr_update_reminders"
on public.remindr_reminders;

create policy "remindr_update_reminders"
on public.remindr_reminders
for update
to authenticated
using (
    owner_id = auth.uid()
    or (
        recipient_id = auth.uid()
        and reminder_type = 'shared'
    )
)
with check (
    owner_id = auth.uid()
    or (
        recipient_id = auth.uid()
        and reminder_type = 'shared'
    )
);


drop policy if exists "remindr_delete_reminders"
on public.remindr_reminders;

create policy "remindr_delete_reminders"
on public.remindr_reminders
for delete
to authenticated
using (
    owner_id = auth.uid()
);


-- =========================================================
-- 7. EMPFÄNGER DÜRFEN NUR DEN STATUS ÄNDERN
-- =========================================================

create or replace function public.remindr_protect_shared_reminder()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin

    -- Besitzer darf seine Erinnerung bearbeiten.
    if old.owner_id = (select auth.uid()) then
        return new;
    end if;

    -- Empfänger darf nur den Erledigt-Status ändern.
    if old.recipient_id = (select auth.uid())
       and old.reminder_type = 'shared' then

        if new.id is distinct from old.id
        or new.owner_id is distinct from old.owner_id
        or new.recipient_id is distinct from old.recipient_id
        or new.title is distinct from old.title
        or new.description is distinct from old.description
        or new.due_at is distinct from old.due_at
        or new.category is distinct from old.category
        or new.priority is distinct from old.priority
        or new.repeat_rule is distinct from old.repeat_rule
        or new.reminder_type is distinct from old.reminder_type
        or new.created_at is distinct from old.created_at then

            raise exception
                'Empfänger dürfen nur den Erledigt-Status ändern.';
        end if;

        return new;
    end if;

    raise exception 'Keine Berechtigung für diese Erinnerung.';
end;
$$;


drop trigger if exists remindr_protect_shared_reminder_trigger
on public.remindr_reminders;

create trigger remindr_protect_shared_reminder_trigger
before update on public.remindr_reminders
for each row
execute function public.remindr_protect_shared_reminder();


-- =========================================================
-- 8. PUSH-SUBSCRIPTIONS – RLS
-- =========================================================

drop policy if exists "remindr_push_select"
on public.remindr_push_subscriptions;

create policy "remindr_push_select"
on public.remindr_push_subscriptions
for select
to authenticated
using (user_id = auth.uid());


drop policy if exists "remindr_push_insert"
on public.remindr_push_subscriptions;

create policy "remindr_push_insert"
on public.remindr_push_subscriptions
for insert
to authenticated
with check (user_id = auth.uid());


drop policy if exists "remindr_push_update"
on public.remindr_push_subscriptions;

create policy "remindr_push_update"
on public.remindr_push_subscriptions
for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());


drop policy if exists "remindr_push_delete"
on public.remindr_push_subscriptions;

create policy "remindr_push_delete"
on public.remindr_push_subscriptions
for delete
to authenticated
using (user_id = auth.uid());


-- =========================================================
-- 9. AUSGEBLENDETE ERINNERUNGEN – RLS
-- =========================================================

drop policy if exists "remindr_dismiss_select"
on public.remindr_reminder_dismissals;

create policy "remindr_dismiss_select"
on public.remindr_reminder_dismissals
for select
to authenticated
using (user_id = auth.uid());


drop policy if exists "remindr_dismiss_insert"
on public.remindr_reminder_dismissals;

create policy "remindr_dismiss_insert"
on public.remindr_reminder_dismissals
for insert
to authenticated
with check (
    user_id = auth.uid()
    and exists (
        select 1
        from public.remindr_reminders r
        where r.id = reminder_id
          and r.recipient_id = auth.uid()
          and r.reminder_type = 'shared'
    )
);


drop policy if exists "remindr_dismiss_delete"
on public.remindr_reminder_dismissals;

create policy "remindr_dismiss_delete"
on public.remindr_reminder_dismissals
for delete
to authenticated
using (user_id = auth.uid());


-- =========================================================
-- 10. BERECHTIGUNGEN
-- =========================================================

grant select, insert, update, delete
on public.remindr_reminders
to authenticated;

grant select, insert, update, delete
on public.remindr_push_subscriptions
to authenticated;

grant select, insert, delete
on public.remindr_reminder_dismissals
to authenticated;


-- =========================================================
-- ENDE REMINDR SCHEMA
-- =========================================================
