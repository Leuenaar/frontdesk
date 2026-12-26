-- ============================================================================
-- PETA FILE
-- FILE    : db/migrations/001_frontdesk.sql
-- TUJUAN  : Tabel untuk STORE=supabase: fd_jobs (booking) dan fd_unanswered
--           (pertanyaan yang tidak bisa dijawab). Hanya server (service_role)
--           yang boleh membaca dan menulis. Aman dijalankan dua kali.
--           Tidak perlu dijalankan kalau STORE=file (bawaan).
-- BAGIAN  : 1 Tabel booking  2 Tabel pertanyaan  3 Kunci akses (RLS)
-- KALAU DIMINTA MENGUBAH
--   - Status booking baru: BAGIAN 1 (check status) DAN apps/server/src/store/types.ts
-- ============================================================================
begin;

-- ===== BAGIAN 1: Bookings =====
create table if not exists public.fd_jobs (
  tenant      text        not null check (tenant ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  ref         text        not null check (char_length(ref) between 4 and 20),
  created_at  timestamptz not null,
  status      text        not null default 'new' check (status in ('new', 'contacted', 'booked', 'done', 'lost')),
  data        jsonb       not null,
  primary key (tenant, ref)
);
create index if not exists fd_jobs_tenant_created on public.fd_jobs (tenant, created_at desc);

-- ===== BAGIAN 2: Unanswered questions (already masked by the server) =====
create table if not exists public.fd_unanswered (
  id          bigint generated always as identity primary key,
  tenant      text        not null check (tenant ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  created_at  timestamptz not null default now(),
  question    text        not null check (char_length(question) between 1 and 500),
  reason      text        not null check (reason in ('not_found', 'out_of_scope')),
  lang        text        not null default 'en' check (char_length(lang) between 2 and 3)
);
create index if not exists fd_unanswered_tenant_created on public.fd_unanswered (tenant, created_at desc);

-- ===== BAGIAN 3: Access: only the server's service_role key =====
alter table public.fd_jobs enable row level security;
alter table public.fd_unanswered enable row level security;
revoke all on public.fd_jobs, public.fd_unanswered from anon, authenticated;
grant select, insert, update, delete on public.fd_jobs, public.fd_unanswered to service_role;

commit;
