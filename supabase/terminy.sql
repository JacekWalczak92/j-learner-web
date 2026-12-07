-- ════════════════════════════════════════════════════════════════════════════
--  J-Learner: wspólne terminy (egzaminy, zaliczenia, deadline’y) — zamiast stałej listy z sesja.js.
--  Wklej w Supabase → SQL Editor → Run. Skrypt jest idempotentny (można uruchomić ponownie).
--  Zasady: każdy zalogowany widzi wszystkie terminy i dodaje nowe; edytuje i usuwa swoje;
--  konto z app_authors (admin) edytuje i usuwa każdy. Kto dodał / ostatnio zmienił — w wierszu.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.shared_terms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  author_name text not null default '' check (char_length(author_name) <= 40),
  subject text not null check (char_length(subject) between 1 and 120),
  kind text not null default 'inne'
    check (kind in ('egzamin', 'zaliczenie', 'kolokwium', 'deadline', 'projekt', 'inne')),
  what text not null default '' check (char_length(what) <= 200),
  date date,                                    -- null = termin jeszcze nieznany
  in_session boolean not null default false,    -- bez daty, ale wiadomo, że w sesji
  hour text not null default '' check (char_length(hour) <= 20),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  updated_by_name text not null default '' check (char_length(updated_by_name) <= 40)
);
create index if not exists shared_terms_date_idx on public.shared_terms (date);

-- Pilnuje pól, których klient nie może podrobić: autor i data dodania zostają, zmienił = bieżące konto.
create or replace function public.shared_terms_guard() returns trigger
  language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := coalesce(auth.uid(), new.user_id);
    new.created_at := now();
    new.updated_by := new.user_id;
    new.updated_by_name := new.author_name;
  else
    new.user_id := old.user_id;
    new.author_name := old.author_name;
    new.created_at := old.created_at;
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists shared_terms_guard on public.shared_terms;
create trigger shared_terms_guard before insert or update on public.shared_terms
  for each row execute function public.shared_terms_guard();

alter table public.shared_terms enable row level security;
grant select, insert, update, delete on public.shared_terms to authenticated;

drop policy if exists "shared_terms_select" on public.shared_terms;
create policy "shared_terms_select" on public.shared_terms
  for select to authenticated using (true);
drop policy if exists "shared_terms_insert" on public.shared_terms;
create policy "shared_terms_insert" on public.shared_terms
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "shared_terms_update" on public.shared_terms;
create policy "shared_terms_update" on public.shared_terms
  for update to authenticated
  using (auth.uid() = user_id or public.is_author(auth.uid()))
  with check (auth.uid() = user_id or public.is_author(auth.uid()));
drop policy if exists "shared_terms_delete" on public.shared_terms;
create policy "shared_terms_delete" on public.shared_terms
  for delete to authenticated using (auth.uid() = user_id or public.is_author(auth.uid()));

-- Start: terminy z dotychczasowej listy (sesja.js, wydruk 16.11.2026) jako wpisy konta autora.
-- Tylko gdy tabela jest pusta — ponowne uruchomienie niczego nie dubluje.
insert into public.shared_terms (user_id, author_name, updated_by_name, subject, kind, what, date, in_session, hour, note)
select a.user_id, 'Jacek', 'Jacek', v.subject, v.kind, v.what, v.date::date, v.in_session, v.hour, v.note
from (select user_id from public.app_authors limit 1) a,
(values
  ('Podstawy ochrony własności intelektualnej', 'zaliczenie', 'zaliczenie na ocenę', '2026-12-06', false, '8:00', 'test · papierowy · w sali'),
  ('Psychologia edukacyjna', 'egzamin', 'egzamin', '2027-01-24', false, '', 'test · papierowy · w sali'),
  ('Psychologia różnic indywidualnych (ćwiczenia)', 'zaliczenie', 'zaliczenie na ocenę', '2027-01-24', false, '', 'test · online · w sali'),
  ('Psychologia różnic indywidualnych (ćwiczenia)', 'projekt', 'projekt', '2027-01-24', false, '', 'projekt · papierowy · w sali'),
  ('Introduction to psychology', 'zaliczenie', 'zaliczenie na ocenę', '2027-01-31', false, '', 'pisemny · online · w sali'),
  ('Introduction to psychology', 'projekt', 'prezentacja', '2027-01-31', false, '', 'projekt · papierowy · w sali'),
  ('Podstawy statystyki psychologicznej (wykład)', 'egzamin', 'egzamin', null, true, '', 'test · papierowy · w sali'),
  ('Psychologia kliniczna dzieci i młodzieży', 'egzamin', 'egzamin', null, true, '', 'test · online · w sali'),
  ('Psychologia poznania społecznego (wykład)', 'egzamin', 'egzamin', null, true, '', 'test · papierowy · w sali'),
  ('Psychologia różnic indywidualnych (wykład)', 'egzamin', 'egzamin', null, true, '', 'test · online · w sali'),
  ('Psychologia wychowawcza', 'egzamin', 'egzamin', null, true, '', 'pisemny · papierowy · w sali'),
  ('Podstawy statystyki psychologicznej (ćwiczenia)', 'zaliczenie', 'zaliczenie na ocenę', null, false, '', ''),
  ('Psychologia poznania społecznego (ćwiczenia)', 'zaliczenie', 'zaliczenie na ocenę', null, false, '', ''),
  ('Socjologia', 'egzamin', 'egzamin', null, false, '', '')
) as v(subject, kind, what, date, in_session, hour, note)
where not exists (select 1 from public.shared_terms);
