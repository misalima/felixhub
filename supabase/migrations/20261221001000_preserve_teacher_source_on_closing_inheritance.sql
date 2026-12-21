begin;

-- A cópia do professor do 4º bimestre para o conselho final mantém a origem do nome.
-- Sem isso, o nome vindo da lotação seria marcado como manual e deixaria de acompanhar a lotação.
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
    set teacher_name = ss.teacher_name,
        teacher_source = coalesce(ss.teacher_source, 'manual'),
        teacher_id = ss.teacher_id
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

-- O nome de exibição vale para o professor em todos os anos letivos.
-- A propagação alcança os conselhos abertos de qualquer ano em que o nome veio da lotação.
create or replace function public.apply_teacher_registry_changes(
  p_school_year smallint,
  p_expected_version bigint,
  p_actor_id uuid,
  p_operations jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_version bigint;
  item jsonb;
  teacher_ids jsonb := '{}'::jsonb;
  teacher_uuid uuid;
  affected integer;
  changed integer := 0;
begin
  insert into public.teacher_assignment_versions (school_year, version)
  values (p_school_year, 1)
  on conflict (school_year) do nothing;

  select version into current_version
  from public.teacher_assignment_versions
  where school_year = p_school_year
  for update;

  if p_expected_version is not null and current_version <> p_expected_version then
    raise exception 'STALE_PREVIEW' using errcode = 'P0001';
  end if;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'teachers', '[]'::jsonb)) loop
    if nullif(item ->> 'id', '') is not null then
      teacher_uuid := (item ->> 'id')::uuid;
      update public.teachers
      set display_name = btrim(item ->> 'displayName'),
          updated_by = p_actor_id
      where id = teacher_uuid;
      if not found then
        raise exception 'TEACHER_NOT_FOUND' using errcode = 'P0001';
      end if;
    else
      insert into public.teachers (full_name, normalized_name, display_name, created_by, updated_by)
      values (btrim(item ->> 'fullName'), btrim(item ->> 'normalizedName'), btrim(item ->> 'displayName'), p_actor_id, p_actor_id)
      on conflict (normalized_name) do update
        set updated_by = p_actor_id
      returning id into teacher_uuid;
    end if;
    teacher_ids := teacher_ids || jsonb_build_object(item ->> 'key', teacher_uuid);
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'assignments', '[]'::jsonb)) loop
    if coalesce((item ->> 'remove')::boolean, false) then
      delete from public.teacher_assignments
      where school_year = p_school_year
        and class_official_code = item ->> 'classCode'
        and subject_normalized_name = item ->> 'subjectNormalizedName';
    else
      teacher_uuid := coalesce(
        (teacher_ids ->> (item ->> 'teacherKey'))::uuid,
        (select id from public.teachers where id::text = item ->> 'teacherKey')
      );
      if teacher_uuid is null then
        raise exception 'ASSIGNMENT_TEACHER_NOT_FOUND' using errcode = 'P0001';
      end if;
      insert into public.teacher_assignments (
        school_year, class_official_code, subject_normalized_name, subject_display_name,
        teacher_id, source, created_by, updated_by
      ) values (
        p_school_year,
        item ->> 'classCode',
        item ->> 'subjectNormalizedName',
        item ->> 'subjectDisplayName',
        teacher_uuid,
        coalesce(nullif(item ->> 'source', ''), 'manual'),
        p_actor_id,
        p_actor_id
      )
      on conflict (school_year, class_official_code, subject_normalized_name) do update
        set teacher_id = excluded.teacher_id,
            subject_display_name = excluded.subject_display_name,
            source = excluded.source,
            updated_by = p_actor_id;
    end if;
    changed := changed + 1;
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'subjectUpdates', '[]'::jsonb)) loop
    teacher_uuid := case
      when nullif(item ->> 'teacherKey', '') is null then null
      else coalesce(
        (teacher_ids ->> (item ->> 'teacherKey'))::uuid,
        (select id from public.teachers where id::text = item ->> 'teacherKey')
      )
    end;
    update public.class_council_subjects s
    set teacher_name = nullif(btrim(item ->> 'teacherName'), ''),
        teacher_source = case
          when nullif(btrim(item ->> 'teacherName'), '') is null then null
          else coalesce(nullif(item ->> 'source', ''), 'assignment')
        end,
        teacher_id = case
          when nullif(btrim(item ->> 'teacherName'), '') is null then null
          else teacher_uuid
        end,
        updated_by = p_actor_id
    from public.class_council_classes cl
    join public.class_councils c on c.id = cl.council_id
    where s.id = (item ->> 'subjectId')::uuid
      and s.council_class_id = cl.id
      and c.school_year = p_school_year
      and c.archived_at is null
      and (
        c.status in ('draft', 'preparation', 'in_progress', 'reopened')
        or (c.status = 'completed' and coalesce((item ->> 'allowCompleted')::boolean, false))
      );
    get diagnostics affected = row_count;
    if affected = 0 then
      raise exception 'SUBJECT_UPDATE_REJECTED' using errcode = 'P0001';
    end if;
    changed := changed + affected;
  end loop;

  update public.class_council_subjects s
  set teacher_name = t.display_name,
      updated_by = p_actor_id
  from public.teachers t,
       public.class_council_classes cl,
       public.class_councils c
  where s.teacher_id = t.id
    and s.teacher_source = 'assignment'
    and s.teacher_name is distinct from t.display_name
    and s.council_class_id = cl.id
    and cl.council_id = c.id
    and c.archived_at is null
    and c.status in ('draft', 'preparation', 'in_progress', 'reopened');

  perform public.bump_teacher_assignment_version(p_school_year);

  return jsonb_build_object('changed', changed, 'version', public.current_teacher_assignment_version(p_school_year));
end;
$$;

revoke all on function public.apply_teacher_registry_changes(smallint, bigint, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_teacher_registry_changes(smallint, bigint, uuid, jsonb) to service_role;

create or replace function public.confirm_teacher_assignment_import(
  p_import_id uuid,
  p_actor_id uuid,
  p_operations jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  import_row public.teacher_assignment_imports%rowtype;
  current_version bigint;
  item jsonb;
  teacher_ids jsonb := '{}'::jsonb;
  teacher_uuid uuid;
  assignment_count integer := 0;
  removal_count integer := 0;
  subject_count integer := 0;
  affected integer;
begin
  select * into import_row
  from public.teacher_assignment_imports
  where id = p_import_id
  for update;

  if not found then
    raise exception 'IMPORT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if import_row.status = 'confirmed' then
    raise exception 'IMPORT_ALREADY_CONFIRMED' using errcode = 'P0001';
  end if;
  if import_row.status <> 'preview' then
    raise exception 'IMPORT_NOT_PENDING' using errcode = 'P0001';
  end if;
  if import_row.blocking_error_count > 0 then
    raise exception 'IMPORT_HAS_BLOCKING_ERRORS' using errcode = 'P0001';
  end if;

  insert into public.teacher_assignment_versions (school_year, version)
  values (import_row.school_year, 1)
  on conflict (school_year) do nothing;

  select version into current_version
  from public.teacher_assignment_versions
  where school_year = import_row.school_year
  for update;

  if current_version <> import_row.base_version then
    raise exception 'STALE_PREVIEW' using errcode = 'P0001';
  end if;

  if p_operations is null or jsonb_typeof(p_operations) <> 'object' then
    raise exception 'INVALID_OPERATIONS' using errcode = 'P0001';
  end if;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'teachers', '[]'::jsonb)) loop
    if nullif(item ->> 'id', '') is not null then
      update public.teachers
      set display_name = btrim(item ->> 'displayName'),
          updated_by = p_actor_id
      where id = (item ->> 'id')::uuid
        and display_name is distinct from btrim(item ->> 'displayName')
      returning id into teacher_uuid;
      teacher_uuid := (item ->> 'id')::uuid;
      if not exists (select 1 from public.teachers where id = teacher_uuid) then
        raise exception 'TEACHER_NOT_FOUND' using errcode = 'P0001';
      end if;
    else
      insert into public.teachers (full_name, normalized_name, display_name, created_by, updated_by)
      values (btrim(item ->> 'fullName'), btrim(item ->> 'normalizedName'), btrim(item ->> 'displayName'), p_actor_id, p_actor_id)
      on conflict (normalized_name) do update
        set display_name = excluded.display_name,
            updated_by = p_actor_id
      returning id into teacher_uuid;
    end if;
    teacher_ids := teacher_ids || jsonb_build_object(item ->> 'key', teacher_uuid);
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'assignments', '[]'::jsonb)) loop
    teacher_uuid := coalesce(
      (teacher_ids ->> (item ->> 'teacherKey'))::uuid,
      (select id from public.teachers where id::text = item ->> 'teacherKey')
    );
    if teacher_uuid is null then
      raise exception 'ASSIGNMENT_TEACHER_NOT_FOUND' using errcode = 'P0001';
    end if;

    insert into public.teacher_assignments (
      school_year, class_official_code, subject_normalized_name, subject_display_name,
      teacher_id, component_status, workload, allocated_on, source, created_by, updated_by
    ) values (
      import_row.school_year,
      item ->> 'classCode',
      item ->> 'subjectNormalizedName',
      item ->> 'subjectDisplayName',
      teacher_uuid,
      nullif(item ->> 'componentStatus', ''),
      nullif(item ->> 'workload', '')::smallint,
      nullif(item ->> 'allocatedOn', '')::date,
      coalesce(nullif(item ->> 'source', ''), import_row.source),
      p_actor_id,
      p_actor_id
    )
    on conflict (school_year, class_official_code, subject_normalized_name) do update
      set subject_display_name = excluded.subject_display_name,
          teacher_id = excluded.teacher_id,
          component_status = coalesce(excluded.component_status, public.teacher_assignments.component_status),
          workload = coalesce(excluded.workload, public.teacher_assignments.workload),
          allocated_on = coalesce(excluded.allocated_on, public.teacher_assignments.allocated_on),
          source = excluded.source,
          updated_by = p_actor_id;
    assignment_count := assignment_count + 1;
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'removals', '[]'::jsonb)) loop
    delete from public.teacher_assignments
    where school_year = import_row.school_year
      and class_official_code = item ->> 'classCode'
      and subject_normalized_name = item ->> 'subjectNormalizedName';
    get diagnostics affected = row_count;
    removal_count := removal_count + affected;
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_operations -> 'subjectUpdates', '[]'::jsonb)) loop
    teacher_uuid := case
      when nullif(item ->> 'teacherKey', '') is null then null
      else coalesce(
        (teacher_ids ->> (item ->> 'teacherKey'))::uuid,
        (select id from public.teachers where id::text = item ->> 'teacherKey')
      )
    end;

    update public.class_council_subjects s
    set teacher_name = nullif(btrim(item ->> 'teacherName'), ''),
        teacher_source = case
          when nullif(btrim(item ->> 'teacherName'), '') is null then null
          else coalesce(nullif(item ->> 'source', ''), 'assignment')
        end,
        teacher_id = case
          when nullif(btrim(item ->> 'teacherName'), '') is null then null
          else teacher_uuid
        end,
        updated_by = p_actor_id
    from public.class_council_classes cl
    join public.class_councils c on c.id = cl.council_id
    where s.id = (item ->> 'subjectId')::uuid
      and s.council_class_id = cl.id
      and c.school_year = import_row.school_year
      and c.archived_at is null
      and (
        c.status in ('draft', 'preparation', 'in_progress', 'reopened')
        or coalesce((item ->> 'allowCompleted')::boolean, false)
      );
    get diagnostics affected = row_count;
    if affected = 0 then
      raise exception 'SUBJECT_UPDATE_REJECTED' using errcode = 'P0001';
    end if;
    subject_count := subject_count + affected;
  end loop;

  -- Propaga nomes de exibição alterados para disciplinas que vieram da lotação, nos conselhos abertos de todos os anos.
  update public.class_council_subjects s
  set teacher_name = t.display_name,
      updated_by = p_actor_id
  from public.teachers t,
       public.class_council_classes cl,
       public.class_councils c
  where s.teacher_id = t.id
    and s.teacher_source = 'assignment'
    and s.teacher_name is distinct from t.display_name
    and s.council_class_id = cl.id
    and cl.council_id = c.id
    and c.archived_at is null
    and c.status in ('draft', 'preparation', 'in_progress', 'reopened');

  update public.teacher_assignment_imports
  set status = 'confirmed',
      confirmed_by = p_actor_id,
      confirmed_at = now()
  where id = p_import_id;

  perform public.bump_teacher_assignment_version(import_row.school_year);

  return jsonb_build_object(
    'assignments', assignment_count,
    'removals', removal_count,
    'subjects', subject_count
  );
end;
$$;


revoke all on function public.confirm_teacher_assignment_import(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_teacher_assignment_import(uuid, uuid, jsonb) to service_role;

commit;
