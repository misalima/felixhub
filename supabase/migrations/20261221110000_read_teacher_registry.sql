begin;

-- Lê em uma única consulta os dados usados pelo cadastro de professores.
-- A resposta em JSON não fica limitada às 1000 linhas por consulta da API.
create or replace function public.read_teacher_registry(p_school_year smallint)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with councils as (
    select c.id, c.term, c.council_kind, c.status
    from public.class_councils c
    where c.school_year = p_school_year
      and c.archived_at is null
  ), classes as (
    select cl.id, cl.council_id, cl.official_code, cl.display_name
    from public.class_council_classes cl
    join councils c on c.id = cl.council_id
  )
  select jsonb_build_object(
    'version', public.current_teacher_assignment_version(p_school_year),
    'teachers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'full_name', t.full_name,
        'normalized_name', t.normalized_name,
        'display_name', t.display_name
      ) order by t.full_name)
      from public.teachers t
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'class_official_code', a.class_official_code,
        'subject_normalized_name', a.subject_normalized_name,
        'subject_display_name', a.subject_display_name,
        'teacher_id', a.teacher_id,
        'source', a.source,
        'component_status', a.component_status
      ) order by a.class_official_code, a.subject_normalized_name)
      from public.teacher_assignments a
      where a.school_year = p_school_year
    ), '[]'::jsonb),
    'councils', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'term', c.term,
        'council_kind', c.council_kind,
        'status', c.status
      ) order by c.id)
      from councils c
    ), '[]'::jsonb),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cl.id,
        'council_id', cl.council_id,
        'official_code', cl.official_code,
        'display_name', cl.display_name
      ) order by cl.id)
      from classes cl
    ), '[]'::jsonb),
    'subjects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'council_class_id', s.council_class_id,
        'normalized_name', s.normalized_name,
        'display_name', s.display_name,
        'teacher_name', s.teacher_name,
        'teacher_source', s.teacher_source,
        'teacher_id', s.teacher_id
      ) order by s.id)
      from public.class_council_subjects s
      join classes cl on cl.id = s.council_class_id
    ), '[]'::jsonb),
    'imports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'source', i.source,
        'file_format', i.file_format,
        'original_file_name', i.original_file_name,
        'status', i.status,
        'created_at', i.created_at,
        'confirmed_at', i.confirmed_at
      ) order by i.created_at desc)
      from (
        select *
        from public.teacher_assignment_imports
        where school_year = p_school_year
        order by created_at desc
        limit 10
      ) i
    ), '[]'::jsonb),
    'council_years', coalesce((
      select jsonb_agg(distinct c.school_year)
      from public.class_councils c
    ), '[]'::jsonb),
    'assignment_years', coalesce((
      select jsonb_agg(distinct a.school_year)
      from public.teacher_assignments a
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.read_teacher_registry(smallint) from public, anon, authenticated;
grant execute on function public.read_teacher_registry(smallint) to service_role;

commit;
