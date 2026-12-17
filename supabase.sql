-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen.
-- Legt eine Tabelle an, in der pro Person eine Zeile mit allen Goals-Daten liegt.
-- Row Level Security sorgt dafür, dass jede Person nur ihre eigene Zeile sehen und ändern kann.

create table if not exists public.goals_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.goals_state enable row level security;

create policy "Eigene Daten lesen" on public.goals_state
  for select using (auth.uid() = user_id);

create policy "Eigene Daten anlegen" on public.goals_state
  for insert with check (auth.uid() = user_id);

create policy "Eigene Daten ändern" on public.goals_state
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
