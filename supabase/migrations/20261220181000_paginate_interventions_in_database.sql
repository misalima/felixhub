begin;

-- Match the existing accent-insensitive search and class keys without treating
-- user-entered percent signs or underscores as wildcards.
create function public.normalize_intervention_text(value text)
returns text
language sql immutable strict
set search_path = ''
as $$
  select lower(regexp_replace(normalize(value, NFD), U&'[\0300-\036f]', '', 'g'));
$$;

create function public.list_intervention_page(
  p_year integer default null,
  p_latest boolean default false,
  p_status text default 'all',
  p_class_keys text[] default '{}',
  p_target_type text default 'all',
  p_responsible text default 'all',
  p_overdue_only boolean default false,
  p_search text default '',
  p_cursor bigint default 0,
  p_limit integer default 40,
  p_all boolean default false,
  p_metadata_only boolean default false,
  p_include_metadata boolean default true,
  p_student_ids uuid[] default null
)
returns jsonb
language sql stable security invoker
set search_path = ''
set timezone = 'UTC'
as $$
  with settings as (
    select (now() at time zone 'America/Maceio')::date as today,
      U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff' as whitespace
  ), catalog as not materialized (
    select i.id, i.created_at, i.status, i.due_date, i.responsible_name,
      i.target_type, i.target_student_id, i.description, i.reason,
      i.status in ('pending', 'in_progress') as is_open,
      y.school_year, y.class_name, y.class_code,
      y.school_year || ':' || case
        when y.class_code = '' and y.class_name = 'Sem turma vinculada' then 'sem-turma'
        else translate(public.normalize_intervention_text(coalesce(nullif(y.class_code, ''), y.class_name)), whitespace || 'ªº', '')
      end as class_key
    from public.class_council_interventions i
    left join public.class_councils c on c.id = i.origin_council_id
    left join public.class_council_classes cl on cl.id = i.origin_class_id
    cross join settings
    cross join lateral (
      select coalesce(i.target_school_year, c.school_year, extract(year from i.created_at at time zone 'UTC')::integer) as school_year,
        coalesce(i.target_class_name, cl.display_name, 'Sem turma vinculada') as class_name,
        coalesce(i.target_class_official_code, cl.official_code, '') as class_code
    ) y
    where p_student_ids is null or i.target_student_id = any(p_student_ids)
  ), effective_year as (
    select case when p_latest then (select max(school_year) from catalog) else p_year end as year
  ), facets as materialized (
    select school_year, class_key, class_name, class_code, created_at, id,
      btrim(responsible_name, whitespace) as responsible
    from catalog cross join settings
    where p_include_metadata
  ), scoped as not materialized (
    select a.*
    from catalog a cross join effective_year e
    where (e.year is null or a.school_year = e.year)
      and (cardinality(p_class_keys) = 0 or a.class_key = any(p_class_keys))
  ), filtered as (
    select a.id, a.created_at
    from scoped a
    cross join settings
    left join public.students s on p_search <> '' and s.id = a.target_student_id
    where (p_status = 'all' or (p_status = 'open' and a.is_open) or a.status = p_status)
      and (p_target_type = 'all' or a.target_type = p_target_type)
      and (p_responsible = 'all' or
        case when p_responsible = 'none' then nullif(a.responsible_name, '') is null
          else a.responsible_name = p_responsible end)
      and (not p_overdue_only or (a.is_open and a.due_date < today))
      and case when p_search = '' then true else strpos(
        btrim(public.normalize_intervention_text(concat_ws(' ', coalesce(s.canonical_name, 'intervenção coletiva'),
          coalesce(s.enrollment_number, ''), a.description, coalesce(a.reason, ''), a.class_name, coalesce(a.responsible_name, ''))), whitespace),
        p_search
      ) > 0 end
  ), page as (
    select * from filtered
    order by created_at desc, id
    offset (case when p_all then 0 else greatest(p_cursor, 0) end)
    limit (case when p_metadata_only then 0 when p_all then null else least(200, greatest(1, p_limit)) end)
  ), page_rows as (
    select i.id, i.source_type, i.target_type, i.description, i.reason, i.responsible_name, i.due_date,
      i.status, i.outcome, i.cancellation_reason, i.created_at, i.updated_at, i.status_changed_at, i.started_at,
      i.completed_at, i.cancelled_at, i.origin_enrollment_id, i.target_school_year, i.target_class_official_code,
      i.target_class_name,
      (select row_to_json(origin) from (
        select c.id, c.school_year, c.term, c.meeting_date, c.current_import_id, c.criteria where c.id is not null
      ) origin) as origin_council,
      (select row_to_json(origin) from (
        select cl.id, cl.display_name, cl.official_code where cl.id is not null
      ) origin) as origin_class,
      (select row_to_json(student) from (
        select s.id, s.canonical_name, s.enrollment_number where s.id is not null
      ) student) as student
    from page
    join public.class_council_interventions i using (id)
    left join public.class_councils c on c.id = i.origin_council_id
    left join public.class_council_classes cl on cl.id = i.origin_class_id
    left join public.students s on s.id = i.target_student_id
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(r order by r.created_at desc, r.id) from page_rows r), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'effectiveYear', (select year from effective_year),
    'meta', case when p_include_metadata then jsonb_build_object(
      'years', coalesce((select jsonb_agg(distinct school_year order by school_year desc) from facets), '[]'::jsonb),
      'classes', coalesce((select jsonb_agg(c) from (
        -- For a repeated class key, retain the label the old descending list
        -- visited last, including the tie-break by id.
        select distinct on (class_key) class_key as key, school_year as year, class_name as name, class_code as code
        from facets order by class_key, created_at, id desc
      ) c), '[]'::jsonb),
      'responsibles', coalesce((select jsonb_agg(r) from (
        select distinct school_year as year, responsible as name
        from facets where responsible <> ''
      ) r), '[]'::jsonb),
      'summary', (select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'inProgress', count(*) filter (where status = 'in_progress'),
        'overdue', count(*) filter (where is_open and due_date < today),
        'withoutResponsible', count(*) filter (where is_open and nullif(responsible_name, '') is null),
        'withoutDueDate', count(*) filter (where is_open and due_date is null)
      ) from scoped cross join settings)
    ) end
  );
$$;

revoke all on function public.normalize_intervention_text(text) from public, anon, authenticated;
grant execute on function public.normalize_intervention_text(text) to service_role;
revoke all on function public.list_intervention_page(integer, boolean, text, text[], text, text, boolean, text, bigint, integer, boolean, boolean, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.list_intervention_page(integer, boolean, text, text[], text, text, boolean, text, bigint, integer, boolean, boolean, boolean, uuid[]) to service_role;

commit;
