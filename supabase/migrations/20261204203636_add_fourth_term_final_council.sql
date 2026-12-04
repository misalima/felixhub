begin;

-- =============================================================================
-- Conselho de Classe do 4º Bimestre (Encerramento Anual)
-- =============================================================================
-- Adiciona configurações de encerramento no conselho, campos de fechamento na
-- turma e no estudante, e tabela dedicada para marcações de ajuste de nota por
-- disciplina (preservadas entre reimportações da planilha do SIGEduc).

alter table public.class_councils
  add column if not exists consider_formative_itineraries boolean not null default false,
  add column if not exists flow_target_rate numeric(5,2)
    check (flow_target_rate is null or (flow_target_rate >= 0 and flow_target_rate <= 100));

comment on column public.class_councils.consider_formative_itineraries is
  'No 4º bimestre, indica se os itinerários formativos contam para progressão/reprovação. Desativado por padrão.';
comment on column public.class_councils.flow_target_rate is
  'Meta percentual de fluxo escolar configurada para acompanhamento em tempo real no 4º bimestre.';

alter table public.class_council_classes
  add column if not exists final_summary text,
  add column if not exists next_year_observations text;

comment on column public.class_council_classes.final_summary is
  'Síntese final da turma registrada no conselho do 4º bimestre.';
comment on column public.class_council_classes.next_year_observations is
  'Observações e encaminhamentos coletivos da turma para o ano letivo seguinte.';

alter table public.class_council_enrollments
  add column if not exists final_result_override text
    check (
      final_result_override is null
      or final_result_override in ('approved', 'partial_progression', 'failed_grade', 'failed_attendance')
    ),
  add column if not exists next_year_notes text;

comment on column public.class_council_enrollments.final_result_override is
  'Deliberação manual do conselho no 4º bimestre quando sobrescreve a projeção automática.';
comment on column public.class_council_enrollments.next_year_notes is
  'Observações individuais do estudante para o próximo ano letivo (ex.: mudança de turma ou modalidade).';

create table if not exists public.class_council_grade_adjustments (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.class_council_enrollments(id) on delete cascade,
  subject_id uuid not null references public.class_council_subjects(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (enrollment_id, subject_id)
);

create index if not exists class_council_grade_adjustments_subject_idx
  on public.class_council_grade_adjustments (subject_id);

create trigger class_council_grade_adjustments_set_updated_at
before update on public.class_council_grade_adjustments
for each row execute function public.class_council_set_updated_at();

create or replace function public.class_council_validate_grade_adjustment_links()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  enrollment_class_id uuid;
  subject_class_id uuid;
begin
  select e.council_class_id
  into enrollment_class_id
  from public.class_council_enrollments e
  where e.id = new.enrollment_id;

  select s.council_class_id
  into subject_class_id
  from public.class_council_subjects s
  where s.id = new.subject_id;

  if enrollment_class_id is null
     or subject_class_id is null
     or enrollment_class_id <> subject_class_id then
    raise exception 'Grade adjustment enrollment and subject must belong to the same class';
  end if;

  return new;
end;
$$;

create trigger class_council_grade_adjustments_validate_links
before insert or update of enrollment_id, subject_id
on public.class_council_grade_adjustments
for each row execute function public.class_council_validate_grade_adjustment_links();

alter table public.class_council_grade_adjustments enable row level security;

drop policy if exists staff_select on public.class_council_grade_adjustments;
create policy staff_select
  on public.class_council_grade_adjustments
  for select
  to authenticated
  using (public.is_active_staff());

revoke all on table public.class_council_grade_adjustments from anon;
revoke all on table public.class_council_grade_adjustments from authenticated;
grant select on table public.class_council_grade_adjustments to authenticated;
grant all on table public.class_council_grade_adjustments to service_role;

comment on table public.class_council_grade_adjustments is
  'Marcações de ajuste de nota por disciplina no conselho do 4º bimestre, preservadas entre reimportações.';

commit;
