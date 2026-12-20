begin;

-- Read one consistent snapshot of the active import without PostgREST row caps
-- or dozens of requests for grades, notes and adjustments.
create function public.read_dashboard_inputs(
  p_council_id uuid,
  p_students_only boolean default false,
  p_search text default ''
)
returns jsonb
language sql stable security invoker
set search_path = ''
set timezone = 'UTC'
as $$
  with council as (
    select id, school_year, term, criteria, current_import_id, consider_formative_itineraries, flow_target_rate
    from public.class_councils
    where id = p_council_id and archived_at is null and current_import_id is not null
  ), current_import as (
    select i.id, i.version, i.source_generated_at, i.confirmed_at, i.warning_count
    from public.class_council_imports i join council c on c.current_import_id = i.id
  ), classes as (
    select cl.id, cl.official_code, cl.display_name, cl.grade_level, cl.shift
    from public.class_council_classes cl join council c on c.id = cl.council_id
  ), active_enrollments as (
    select e.id, e.council_class_id, e.student_id, e.discussed, e.activities_status, e.final_result_override,
      coalesce(e.pedagogical_observation <> '', false) as has_observation,
      coalesce(e.positive_notes <> '', false) as has_positive_notes,
      snap.imported_name as name, s.enrollment_number, s.current_situation, snap.attendance_rate, snap.enrollment_status,
      cl.display_name as class_name
    from council c
    join public.class_council_student_snapshots snap on snap.import_id = c.current_import_id
    join public.class_council_enrollments e on e.id = snap.enrollment_id
    join classes cl on cl.id = e.council_class_id
    join public.students s on s.id = e.student_id
  ), selected_enrollments as (
    select * from active_enrollments e
    where not p_students_only or p_search = '' or strpos(
      lower(regexp_replace(normalize(e.name || ' ' || e.enrollment_number || ' ' || e.class_name, NFD), U&'[\0300-\036f]', '', 'g')),
      p_search
    ) > 0
  ), subjects as (
    select s.id, s.normalized_name, s.display_name
    from public.class_council_subjects s join classes cl on cl.id = s.council_class_id
  ), student_targets as (
    -- Resolve the target against all active enrollments before narrowing a search.
    select distinct on (student_id) student_id, id from active_enrollments order by student_id, id desc
  ), interventions as (
    select coalesce(cl.id, i.origin_class_id) as class_id,
      coalesce(e.id, i.origin_enrollment_id) as enrollment_id
    from public.class_council_interventions i cross join council c
    left join student_targets e on e.student_id = i.target_student_id
    left join classes cl on cl.official_code = i.target_class_official_code
    where i.status in ('pending', 'in_progress')
      and (i.origin_council_id = c.id or (i.target_school_year = c.school_year and (e.id is not null or cl.id is not null)))
  )
  select jsonb_build_object(
    'council', (select to_jsonb(c) from council c),
    'importRecord', (select to_jsonb(i) from current_import i),
    'classes', coalesce((select jsonb_agg(cl order by cl.display_name) from classes cl), '[]'::jsonb),
    'enrollments', coalesce((select jsonb_agg(e order by e.id) from selected_enrollments e), '[]'::jsonb),
    'subjects', coalesce((select jsonb_agg(s) from subjects s), '[]'::jsonb),
    'interventionTotal', case when p_students_only then 0 else (select count(*) from interventions) end,
    'interventionsByClass', case when p_students_only then '[]'::jsonb else coalesce((
      select jsonb_agg(i) from (
        select class_id as id, count(*) as count from interventions where class_id is not null group by class_id
      ) i
    ), '[]'::jsonb) end,
    'interventionsByEnrollment', coalesce((
      select jsonb_agg(i) from (
        select i.enrollment_id as id, count(*) as count
        from interventions i join selected_enrollments e on e.id = i.enrollment_id
        group by i.enrollment_id
      ) i
    ), '[]'::jsonb),
    -- This is the largest part of the transfer: use tuples instead of repeating
    -- the field names on every grade and send only whether absences are missing.
    'results', coalesce((
      select jsonb_agg(jsonb_build_array(r.enrollment_id, r.subject_id, r.term, r.grade, r.grade_marker, r.absences is null) order by r.id)
      from public.class_council_results r
      join council c on c.current_import_id = r.import_id and r.term <= c.term
      join selected_enrollments e on e.id = r.enrollment_id
    ), '[]'::jsonb),
    'behaviorCounts', case when p_students_only then '[]'::jsonb else coalesce((
      select jsonb_agg(b) from (
        select b.enrollment_id, count(*) as count
        from public.class_council_behaviors b
        join active_enrollments e on e.id = b.enrollment_id
        group by b.enrollment_id
      ) b
    ), '[]'::jsonb) end,
    'gradeAdjustments', coalesce((
      select jsonb_agg(a) from (
        select a.enrollment_id, a.subject_id, a.adjustment_type
        from public.class_council_grade_adjustments a
        join selected_enrollments e on e.id = a.enrollment_id
        where exists (select 1 from council where term = 4)
      ) a
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.read_dashboard_inputs(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.read_dashboard_inputs(uuid, boolean, text) to service_role;

commit;
