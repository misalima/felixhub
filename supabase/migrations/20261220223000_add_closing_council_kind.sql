begin;

-- Novo tipo de conselho: "final" (conselho final), adicional aos conselhos bimestrais.
-- Os conselhos existentes permanecem "bimester", inclusive o conselho do 4º bimestre.
alter table public.class_councils
  add column if not exists council_kind text not null default 'bimester',
  add column if not exists closing_inheritance_completed_at timestamptz;

comment on column public.class_councils.closing_inheritance_completed_at is
  'No conselho final, registra quando as decisões por disciplina e as anotações do conselho do 4º bimestre foram copiadas. A cópia acontece uma única vez, para que reimportações não desfaçam decisões alteradas depois.';

alter table public.class_councils
  drop constraint if exists class_councils_council_kind_check;

alter table public.class_councils
  add constraint class_councils_council_kind_check
  check (council_kind in ('bimester', 'final'));

alter table public.class_councils
  drop constraint if exists class_councils_final_kind_term_check;

alter table public.class_councils
  add constraint class_councils_final_kind_term_check
  check (council_kind <> 'final' or term = 4);

comment on column public.class_councils.council_kind is
  'Tipo do conselho: bimester (conselho de bimestre, padrão) ou final (conselho final, realizado após o 4º bimestre).';

-- O conselho final usa o termo 4 para ler as notas anuais e pode coexistir com o conselho do 4º bimestre.
drop index if exists public.class_councils_active_period_uidx;
create unique index class_councils_active_period_uidx
  on public.class_councils (school_year, term, offering, council_kind)
  where archived_at is null;

-- Deliberação do conselho final: aprovação condicionada ao comparecimento para prova pendente.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'class_council_enrollments'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%final_result_override%'
  loop
    execute format('alter table public.class_council_enrollments drop constraint %I', constraint_name);
  end loop;
end;
$$;

alter table public.class_council_enrollments
  add constraint class_council_enrollments_final_result_override_check
  check (
    final_result_override is null
    or final_result_override in ('approved', 'partial_progression', 'failed_grade', 'failed_attendance', 'conditional_approval')
  );

-- Decisão por disciplina no conselho final: além de aprovar e manter a prova pendente,
-- o conselho pode marcar a disciplina como reprovada.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'class_council_grade_adjustments'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%adjustment_type%'
  loop
    execute format('alter table public.class_council_grade_adjustments drop constraint %I', constraint_name);
  end loop;
end;
$$;

alter table public.class_council_grade_adjustments
  add constraint class_council_grade_adjustments_adjustment_type_check
  check (adjustment_type in ('approve', 'allow_final_exam', 'fail')),
  add column if not exists inherited_from_fourth_term boolean not null default false;

comment on column public.class_council_grade_adjustments.adjustment_type is
  'Tipo de decisão por disciplina: approve (aprovar), allow_final_exam (liberar/manter prova pendente) ou fail (reprovar no conselho final).';
comment on column public.class_council_grade_adjustments.inherited_from_fourth_term is
  'Indica que a decisão por disciplina foi copiada do conselho do 4º bimestre para o conselho final.';

-- Copia uma única vez, para o conselho final, as decisões por disciplina, as anotações
-- de alunos e turmas e a configuração de itinerários do conselho do 4º bimestre do mesmo ano.
-- O resultado manual do aluno no 4º bimestre não é copiado.
create or replace function public.copy_fourth_term_decisions_to_closing_council(p_council_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.class_councils%rowtype;
  source public.class_councils%rowtype;
begin
  select * into target
  from public.class_councils
  where id = p_council_id
  for update;

  if not found or target.council_kind <> 'final' or target.closing_inheritance_completed_at is not null then
    return;
  end if;

  -- Sem importação confirmada no conselho final, ainda não há turmas para receber a cópia.
  if target.current_import_id is null then
    return;
  end if;

  select * into source
  from public.class_councils
  where school_year = target.school_year
    and term = 4
    and offering = target.offering
    and council_kind = 'bimester'
    and archived_at is null
  limit 1;

  -- Sem o conselho do 4º bimestre ainda importado, a cópia fica pendente para uma próxima abertura.
  if not found or source.current_import_id is null then
    return;
  end if;

  if found then
    insert into public.class_council_grade_adjustments (
      enrollment_id, subject_id, adjustment_type, inherited_from_fourth_term, created_by, updated_by
    )
    select te.id, ts.id, a.adjustment_type, true, a.created_by, a.updated_by
    from public.class_council_grade_adjustments a
    join public.class_council_enrollments se on se.id = a.enrollment_id
    join public.class_council_classes sc on sc.id = se.council_class_id and sc.council_id = source.id
    join public.class_council_subjects ss on ss.id = a.subject_id and ss.council_class_id = sc.id
    join public.class_council_classes tc on tc.council_id = target.id and tc.official_code = sc.official_code
    join public.class_council_enrollments te on te.council_class_id = tc.id and te.student_id = se.student_id
    join public.class_council_subjects ts on ts.council_class_id = tc.id and ts.normalized_name = ss.normalized_name
    where a.adjustment_type in ('approve', 'allow_final_exam')
    on conflict (enrollment_id, subject_id) do nothing;

    update public.class_council_enrollments te
    set next_year_notes = coalesce(te.next_year_notes, se.next_year_notes),
        pedagogical_observation = coalesce(te.pedagogical_observation, se.pedagogical_observation),
        positive_notes = coalesce(te.positive_notes, se.positive_notes)
    from public.class_council_enrollments se
    join public.class_council_classes sc on sc.id = se.council_class_id and sc.council_id = source.id
    join public.class_council_classes tc on tc.council_id = target.id and tc.official_code = sc.official_code
    where te.council_class_id = tc.id
      and te.student_id = se.student_id;

    update public.class_council_subjects ts
    set teacher_name = ss.teacher_name
    from public.class_council_subjects ss
    join public.class_council_classes sc on sc.id = ss.council_class_id and sc.council_id = source.id
    join public.class_council_classes tc on tc.council_id = target.id and tc.official_code = sc.official_code
    where ts.council_class_id = tc.id
      and ts.normalized_name = ss.normalized_name
      and ts.teacher_name is null
      and ss.teacher_name is not null;

    update public.class_council_classes tc
    set final_summary = coalesce(tc.final_summary, sc.final_summary),
        next_year_observations = coalesce(tc.next_year_observations, sc.next_year_observations),
        class_strengths = coalesce(tc.class_strengths, sc.class_strengths),
        general_difficulties = coalesce(tc.general_difficulties, sc.general_difficulties),
        behavior_and_coexistence = coalesce(tc.behavior_and_coexistence, sc.behavior_and_coexistence),
        learning_aspects = coalesce(tc.learning_aspects, sc.learning_aspects),
        collective_strategies = coalesce(tc.collective_strategies, sc.collective_strategies)
    from public.class_council_classes sc
    where sc.council_id = source.id
      and tc.council_id = target.id
      and tc.official_code = sc.official_code;

    update public.class_councils
    set consider_formative_itineraries = source.consider_formative_itineraries,
        flow_target_rate = coalesce(flow_target_rate, source.flow_target_rate)
    where id = target.id;
  end if;

  update public.class_councils
  set closing_inheritance_completed_at = now()
  where id = target.id;
end;
$$;

revoke all on function public.copy_fourth_term_decisions_to_closing_council(uuid) from public, anon, authenticated;
grant execute on function public.copy_fourth_term_decisions_to_closing_council(uuid) to service_role;

-- Mantém a leitura dos inputs acadêmicos e inclui a indicação de decisão herdada do 4º bimestre.
create or replace function public.read_council_academic_inputs(p_council_id uuid, p_import_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with council as (
    select c.id, c.term, c.criteria, c.consider_formative_itineraries
    from public.class_councils c
    join public.class_council_imports i on i.council_id = c.id and i.id = p_import_id
    where c.id = p_council_id and c.archived_at is null
  ), classes as (
    select cl.id, cl.grade_level
    from public.class_council_classes cl
    join council c on c.id = cl.council_id
  ), active as (
    select e.id, e.council_class_id, e.student_id, e.activities_status, e.attendance_situation,
      e.final_result_override, e.next_year_notes,
      jsonb_build_object('canonical_name', s.canonical_name, 'enrollment_number', s.enrollment_number,
        'current_situation', s.current_situation) as students,
      snap.imported_name, snap.attendance_rate, snap.enrollment_status, snap.report_position
    from public.class_council_student_snapshots snap
    join public.class_council_enrollments e on e.id = snap.enrollment_id
    join classes cl on cl.id = e.council_class_id
    join public.students s on s.id = e.student_id
    where snap.import_id = p_import_id
  ), subjects as (
    select s.id, s.council_class_id, s.display_name, s.teacher_name
    from public.class_council_subjects s join classes cl on cl.id = s.council_class_id
  ), adjustments as (
    select a.enrollment_id, a.subject_id, a.adjustment_type, a.inherited_from_fourth_term
    from public.class_council_grade_adjustments a join active e on e.id = a.enrollment_id
    where exists (select 1 from council where term = 4)
  )
  select jsonb_build_object(
    'council', (select to_jsonb(c) from council c),
    'classes', coalesce((select jsonb_agg(cl) from classes cl), '[]'::jsonb),
    'enrollments', coalesce((select jsonb_agg(e order by e.id) from active e), '[]'::jsonb),
    'subjects', coalesce((select jsonb_agg(s) from subjects s), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(a) from adjustments a), '[]'::jsonb),
    'results', coalesce((
      select jsonb_agg(jsonb_build_array(r.enrollment_id, r.subject_id, r.term, r.grade, r.grade_marker) order by r.id)
      from public.class_council_results r join council c on r.term <= c.term
      where r.import_id = p_import_id
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.read_council_academic_inputs(uuid, uuid) from public, anon, authenticated;
grant execute on function public.read_council_academic_inputs(uuid, uuid) to service_role;

-- Consultas que escolhem um conselho por ano/bimestre continuam usando apenas os conselhos bimestrais.
create or replace function public.read_dashboard_overview_context()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'councilId', id, 'year', school_year, 'term', term, 'importId', current_import_id
      ) order by school_year desc, term desc, id)
      from public.class_councils
      where current_import_id is not null and archived_at is null and council_kind = 'bimester'
    ), '[]'::jsonb),
    'revision', (select revision::text from public.dashboard_overview_revisions where transaction_id = 0)
  );
$$;
revoke all on function public.read_dashboard_overview_context() from public, anon, authenticated;
grant execute on function public.read_dashboard_overview_context() to service_role;

create or replace function public.read_missing_grades_report(p_year integer, p_term integer)
returns jsonb
language sql stable security invoker
set search_path = ''
set timezone = 'UTC'
as $$
  with selected_period as (
    select id, school_year, term, current_import_id
    from public.class_councils
    where school_year = p_year and term = p_term and archived_at is null and current_import_id is not null
      and council_kind = 'bimester'
    order by id
    limit 1
  ), selected as (
    select p.id, p.school_year, p.term, i.id as import_id, i.version, i.source_generated_at
    from selected_period p
    join public.class_council_imports i on i.id = p.current_import_id
    where exists (select 1 from public.class_council_classes cl where cl.council_id = p.id)
  ), missing_by_term as (
    select cl.id as class_id, r.subject_id, r.term, count(*) as missing_grades
    from selected c
    join public.class_council_results r on r.import_id = c.import_id and r.term <= c.term
    join public.class_council_student_snapshots snap on snap.import_id = r.import_id and snap.enrollment_id = r.enrollment_id
    join public.class_council_enrollments e on e.id = snap.enrollment_id
    join public.class_council_classes cl on cl.id = e.council_class_id and cl.council_id = c.id
    join public.class_council_subjects s on s.id = r.subject_id
    join public.class_council_classes subject_class on subject_class.id = s.council_class_id and subject_class.council_id = c.id
    where r.grade is null
      -- Same whitespace as the JS grade marker's trim(); a numeric zero and
      -- nonempty special markers other than '*' are never counted.
      and btrim(coalesce(r.grade_marker, ''), U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff') in ('', '*')
    group by cl.id, r.subject_id, r.term
  ), details as (
    select cl.id as "classId", cl.display_name as "className", cl.official_code as "classCode",
      s.id as "subjectId", s.display_name as "subjectName", sum(m.missing_grades) as "missingGrades",
      jsonb_agg(jsonb_build_object('term', m.term, 'missingGrades', m.missing_grades) order by m.term) as "byTerm"
    from missing_by_term m
    join public.class_council_classes cl on cl.id = m.class_id
    join public.class_council_subjects s on s.id = m.subject_id
    group by cl.id, s.id
  )
  select jsonb_build_object(
    'selected', (select jsonb_build_object('councilId', id, 'year', school_year, 'term', term) from selected),
    'source', (select jsonb_build_object('version', version, 'generatedAt', source_generated_at) from selected),
    'totalMissingGrades', coalesce((select sum(missing_grades) from missing_by_term), 0),
    'details', coalesce((select jsonb_agg(d) from details d), '[]'::jsonb)
  );
$$;

revoke all on function public.read_missing_grades_report(integer, integer) from public, anon, authenticated;
grant execute on function public.read_missing_grades_report(integer, integer) to service_role;

create or replace function public.set_student_current_situation(
  p_student_id uuid,
  p_situation text,
  p_actor_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_situation not in ('regular', 'infrequent', 'dropout', 'transferred') then
    raise exception 'Invalid student situation';
  end if;

  update public.students
  set current_situation = p_situation,
      situation_updated_at = now(),
      situation_updated_by = p_actor_id
  where id = p_student_id;

  if not found then
    raise exception 'Student not found';
  end if;

  with latest_council as (
    select id, current_import_id
    from public.class_councils
    where archived_at is null
      and current_import_id is not null
      and council_kind = 'bimester'
    order by school_year desc, term desc, meeting_date desc
    limit 1
  )
  update public.class_council_enrollments enrollment
  set attendance_situation = p_situation,
      updated_by = p_actor_id
  from public.class_council_classes council_class, latest_council council
  where enrollment.student_id = p_student_id
    and enrollment.council_class_id = council_class.id
    and council_class.council_id = council.id
    and exists (
      select 1
      from public.class_council_student_snapshots snapshot
      where snapshot.enrollment_id = enrollment.id
        and snapshot.import_id = council.current_import_id
    );
end;
$$;

revoke all on function public.set_student_current_situation(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.set_student_current_situation(uuid, text, uuid) to service_role;

commit;
