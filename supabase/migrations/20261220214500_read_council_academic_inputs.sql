begin;

-- One snapshot for the Council page and the final-flow calculation. Keep all
-- results in the selected import because the non-final ranking uses them.
create function public.read_council_academic_inputs(p_council_id uuid, p_import_id uuid)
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
    select a.enrollment_id, a.subject_id, a.adjustment_type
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

commit;
