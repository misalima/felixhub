begin;

-- =============================================================================
-- Hardening de RLS e privilégios nas tabelas legadas
-- =============================================================================
-- Todas as operações de simulados (questions, exams, exam_questions) já passam
-- exclusivamente pelas rotas /api/* do servidor usando service_role, validando
-- sessão de staff (sb_access_token) ou cookie assinado de professor
-- (teacher_session). A consulta pública de alunos_boletins está desativada e
-- não deve expor dados pessoais (como data_nascimento e matrícula) para anon.

-- 1. alunos_boletins: bloqueia leitura pública direta pelo navegador
alter table public.alunos_boletins enable row level security;
drop policy if exists "Permitir leitura pública" on public.alunos_boletins;
revoke all on table public.alunos_boletins from anon, authenticated;
grant all on table public.alunos_boletins to service_role;

-- 2. questions: bloqueia leitura direta do banco de questões/gabaritos
alter table public.questions enable row level security;
drop policy if exists "questions_select_all" on public.questions;
revoke all on table public.questions from anon, authenticated;
grant all on table public.questions to service_role;

-- 3. exams: remove acesso direto ALL do cliente (mantém apenas via service_role)
alter table public.exams enable row level security;
drop policy if exists "exams_auth_only" on public.exams;
revoke all on table public.exams from anon, authenticated;
grant all on table public.exams to service_role;

-- 4. exam_questions: remove acesso direto ALL do cliente (mantém apenas via service_role)
alter table public.exam_questions enable row level security;
drop policy if exists "exam_questions_auth_only" on public.exam_questions;
revoke all on table public.exam_questions from anon, authenticated;
grant all on table public.exam_questions to service_role;

-- 5. profiles: restringe explicitamente SELECT ao role authenticated e revoga anon
alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles"
  on public.profiles
  for select
  to authenticated
  using (public.is_admin());

revoke all on table public.profiles from anon;
grant select on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

commit;
