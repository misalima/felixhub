begin;

-- Cadastro central de professores e lotação por ano letivo.

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (btrim(full_name) <> ''),
  normalized_name text not null unique check (btrim(normalized_name) <> ''),
  display_name text not null check (btrim(display_name) <> ''),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  school_year smallint not null check (school_year between 2020 and 2100),
  class_official_code text not null check (btrim(class_official_code) <> ''),
  subject_normalized_name text not null check (btrim(subject_normalized_name) <> ''),
  subject_display_name text not null check (btrim(subject_display_name) <> ''),
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  component_status text check (component_status is null or component_status in ('ABERTA', 'CONSOLIDADA')),
  workload smallint check (workload is null or workload >= 0),
  allocated_on date,
  source text not null check (source in ('sigeduc', 'template', 'manual')),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_year, class_official_code, subject_normalized_name)
);

create index teacher_assignments_teacher_idx on public.teacher_assignments (teacher_id);

create table public.teacher_assignment_versions (
  school_year smallint primary key check (school_year between 2020 and 2100),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table public.teacher_assignment_imports (
  id uuid primary key default gen_random_uuid(),
  school_year smallint not null check (school_year between 2020 and 2100),
  source text not null check (source in ('sigeduc', 'template')),
  file_format text not null check (file_format in ('pdf', 'xls_html', 'xlsx')),
  original_file_name text not null,
  status text not null default 'preview' check (status in ('preview', 'confirmed', 'discarded')),
  base_version bigint not null,
  blocking_error_count integer not null default 0 check (blocking_error_count >= 0),
  summary jsonb not null default '{}'::jsonb,
  preview jsonb not null default '{}'::jsonb,
  created_by uuid not null references public.profiles(id),
  confirmed_by uuid references public.profiles(id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(summary) = 'object'),
  check (jsonb_typeof(preview) = 'object')
);

create index teacher_assignment_imports_year_idx
  on public.teacher_assignment_imports (school_year, created_at desc);

alter table public.class_council_subjects
  add column teacher_source text check (teacher_source is null or teacher_source in ('manual', 'assignment')),
  add column teacher_id uuid references public.teachers(id) on delete set null;

-- Nomes preenchidos antes desta funcionalidade são considerados manuais.
update public.class_council_subjects
set teacher_source = 'manual'
where teacher_name is not null and btrim(teacher_name) <> '';

comment on table public.teachers is 'Cadastro central de professores, com nome completo e nome de exibição usado nos conselhos.';
comment on table public.teacher_assignments is 'Lotação de professores por ano letivo, turma e disciplina.';
comment on table public.teacher_assignment_imports is 'Prévias e confirmações de importação da lotação, sem o arquivo original e sem matrícula.';
comment on column public.class_council_subjects.teacher_source is 'Origem do teacher_name: manual quando editado na turma, assignment quando veio da lotação central.';

create trigger teachers_set_updated_at
before update on public.teachers
for each row execute function public.class_council_set_updated_at();

create trigger teacher_assignments_set_updated_at
before update on public.teacher_assignments
for each row execute function public.class_council_set_updated_at();

create trigger teacher_assignment_imports_set_updated_at
before update on public.teacher_assignment_imports
for each row execute function public.class_council_set_updated_at();

-- Edição do nome do professor fora da aplicação da lotação marca o valor como manual.
create or replace function public.mark_subject_teacher_source()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.teacher_name is not null and btrim(new.teacher_name) <> '' and new.teacher_source is null then
      new.teacher_source := 'manual';
    end if;
    return new;
  end if;

  if new.teacher_name is distinct from old.teacher_name
     and new.teacher_source is not distinct from old.teacher_source
     and new.teacher_id is not distinct from old.teacher_id then
    if new.teacher_name is null or btrim(new.teacher_name) = '' then
      new.teacher_source := null;
      new.teacher_id := null;
    else
      new.teacher_source := 'manual';
      new.teacher_id := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger class_council_subjects_teacher_source
before insert or update on public.class_council_subjects
for each row execute function public.mark_subject_teacher_source();

-- Versão dos dados por ano, usada para recusar prévias desatualizadas.
create or replace function public.bump_teacher_assignment_version(p_school_year smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_school_year is null then
    return;
  end if;
  insert into public.teacher_assignment_versions (school_year, version)
  values (p_school_year, 2)
  on conflict (school_year) do update
    set version = public.teacher_assignment_versions.version + 1,
        updated_at = now();
end;
$$;

create or replace function public.current_teacher_assignment_version(p_school_year smallint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select v.version from public.teacher_assignment_versions v where v.school_year = p_school_year),
    1
  );
$$;

create or replace function public.bump_version_on_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.bump_teacher_assignment_version(old.school_year);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.school_year is distinct from old.school_year) then
    perform public.bump_teacher_assignment_version(new.school_year);
  elsif tg_op = 'UPDATE' then
    perform public.bump_teacher_assignment_version(new.school_year);
  end if;
  return null;
end;
$$;

create trigger teacher_assignments_bump_version
after insert or update or delete on public.teacher_assignments
for each row execute function public.bump_version_on_assignment_change();

create or replace function public.bump_version_on_teacher_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  year_row record;
begin
  if tg_op = 'UPDATE'
     and new.display_name is not distinct from old.display_name
     and new.full_name is not distinct from old.full_name
     and new.normalized_name is not distinct from old.normalized_name
     and new.is_active is not distinct from old.is_active then
    return null;
  end if;
  for year_row in
    select distinct school_year from public.teacher_assignments
    union
    select distinct school_year from public.class_councils
    union
    select school_year from public.teacher_assignment_versions
  loop
    perform public.bump_teacher_assignment_version(year_row.school_year::smallint);
  end loop;
  return null;
end;
$$;

create trigger teachers_bump_version
after insert or update or delete on public.teachers
for each row execute function public.bump_version_on_teacher_change();

create or replace function public.bump_version_on_subject_teacher_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  year_value smallint;
begin
  if tg_op = 'UPDATE'
     and new.teacher_name is not distinct from old.teacher_name
     and new.teacher_source is not distinct from old.teacher_source
     and new.teacher_id is not distinct from old.teacher_id then
    return null;
  end if;
  select c.school_year into year_value
  from public.class_council_classes cl
  join public.class_councils c on c.id = cl.council_id
  where cl.id = coalesce(new.council_class_id, old.council_class_id);
  perform public.bump_teacher_assignment_version(year_value);
  return null;
end;
$$;

create trigger class_council_subjects_teacher_version
after insert or update or delete on public.class_council_subjects
for each row execute function public.bump_version_on_subject_teacher_change();

create or replace function public.bump_version_on_council_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (
    new.status is distinct from old.status
    or new.archived_at is distinct from old.archived_at
    or new.school_year is distinct from old.school_year
  ) then
    perform public.bump_teacher_assignment_version(old.school_year);
    if new.school_year is distinct from old.school_year then
      perform public.bump_teacher_assignment_version(new.school_year);
    end if;
  elsif tg_op = 'INSERT' then
    perform public.bump_teacher_assignment_version(new.school_year);
  elsif tg_op = 'DELETE' then
    perform public.bump_teacher_assignment_version(old.school_year);
  end if;
  return null;
end;
$$;

create trigger class_councils_teacher_version
after insert or update or delete on public.class_councils
for each row execute function public.bump_version_on_council_status_change();

-- Aplica a lotação central às disciplinas vazias de um conselho aberto.
create or replace function public.apply_teacher_assignments_to_council(p_council_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  council public.class_councils%rowtype;
  updated_count integer := 0;
begin
  select * into council from public.class_councils where id = p_council_id;
  if not found
     or council.archived_at is not null
     or council.status not in ('draft', 'preparation', 'in_progress', 'reopened') then
    return 0;
  end if;

  update public.class_council_subjects s
  set teacher_name = t.display_name,
      teacher_source = 'assignment',
      teacher_id = t.id
  from public.class_council_classes cl
  join public.teacher_assignments a
    on a.school_year = council.school_year
   and a.class_official_code = cl.official_code
  join public.teachers t on t.id = a.teacher_id
  where cl.council_id = p_council_id
    and s.council_class_id = cl.id
    and s.normalized_name = a.subject_normalized_name
    and (s.teacher_name is null or btrim(s.teacher_name) = '');

  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

-- Confirma uma prévia de importação em uma única transação.
-- p_operations contém as decisões calculadas pelo servidor a partir da prévia revisada:
-- {
--   "teachers": [{"key", "id", "fullName", "normalizedName", "displayName"}],
--   "assignments": [{"classCode", "subjectNormalizedName", "subjectDisplayName", "teacherKey", "componentStatus", "workload", "allocatedOn", "source"}],
--   "removals": [{"classCode", "subjectNormalizedName"}],
--   "subjectUpdates": [{"subjectId", "teacherName", "teacherKey", "source"}]
-- }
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

  -- Propaga nomes de exibição alterados para disciplinas que vieram da lotação, nos conselhos abertos.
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
    and c.school_year = import_row.school_year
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

-- Alterações manuais da lotação central, do nome de exibição e aplicação a conselhos concluídos.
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
    and c.school_year = p_school_year
    and c.archived_at is null
    and c.status in ('draft', 'preparation', 'in_progress', 'reopened');

  perform public.bump_teacher_assignment_version(p_school_year);

  return jsonb_build_object('changed', changed, 'version', public.current_teacher_assignment_version(p_school_year));
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'teachers',
    'teacher_assignments',
    'teacher_assignment_versions',
    'teacher_assignment_imports'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists staff_select on public.%I', table_name);
    execute format(
      'create policy staff_select on public.%I for select to authenticated using (public.is_active_staff())',
      table_name
    );
    execute format('revoke all on table public.%I from anon', table_name);
    execute format('revoke all on table public.%I from authenticated', table_name);
    execute format('grant select on table public.%I to authenticated', table_name);
    execute format('grant all on table public.%I to service_role', table_name);
  end loop;
end;
$$;

revoke all on function public.bump_teacher_assignment_version(smallint) from public, anon, authenticated;
revoke all on function public.current_teacher_assignment_version(smallint) from public, anon, authenticated;
revoke all on function public.apply_teacher_assignments_to_council(uuid) from public, anon, authenticated;
revoke all on function public.confirm_teacher_assignment_import(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.apply_teacher_registry_changes(smallint, bigint, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mark_subject_teacher_source() from public, anon, authenticated;
revoke all on function public.bump_version_on_assignment_change() from public, anon, authenticated;
revoke all on function public.bump_version_on_teacher_change() from public, anon, authenticated;
revoke all on function public.bump_version_on_subject_teacher_change() from public, anon, authenticated;
revoke all on function public.bump_version_on_council_status_change() from public, anon, authenticated;

grant execute on function public.bump_teacher_assignment_version(smallint) to service_role;
grant execute on function public.current_teacher_assignment_version(smallint) to service_role;
grant execute on function public.apply_teacher_assignments_to_council(uuid) to service_role;
grant execute on function public.confirm_teacher_assignment_import(uuid, uuid, jsonb) to service_role;
grant execute on function public.apply_teacher_registry_changes(smallint, bigint, uuid, jsonb) to service_role;

commit;
