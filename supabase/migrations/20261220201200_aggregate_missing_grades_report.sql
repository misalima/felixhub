begin;

create function public.read_missing_grades_report(p_year integer, p_term integer)
returns jsonb
language sql stable security invoker
set search_path = ''
set timezone = 'UTC'
as $$
  with selected_period as (
    select id, school_year, term, current_import_id
    from public.class_councils
    where school_year = p_year and term = p_term and archived_at is null and current_import_id is not null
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

commit;
