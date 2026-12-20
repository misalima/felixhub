begin;

-- Row 0 is the visible revision. Other rows are temporary markers, one per
-- writing transaction, coalescing changes across statements and relations.
create table public.dashboard_overview_revisions (
  transaction_id bigint primary key,
  revision bigint not null default 0
);
alter table public.dashboard_overview_revisions enable row level security;
revoke all on table public.dashboard_overview_revisions from public, anon, authenticated, service_role;
grant select on table public.dashboard_overview_revisions to service_role;
insert into public.dashboard_overview_revisions (transaction_id) values (0);

create function public.mark_dashboard_overview_dirty()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.dashboard_overview_revisions (transaction_id)
  values (txid_current())
  on conflict do nothing;
  return null;
end;
$$;
revoke all on function public.mark_dashboard_overview_dirty() from public, anon, authenticated;

create function public.bump_dashboard_overview_revision()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.dashboard_overview_revisions
  set revision = revision + 1
  where transaction_id = 0;
  delete from public.dashboard_overview_revisions where transaction_id = new.transaction_id;
  return null;
end;
$$;
revoke all on function public.bump_dashboard_overview_revision() from public, anon, authenticated;

-- Bump atomically with the source changes, but lock the shared revision only
-- at commit instead of serializing ordinary writes on unrelated tables.
create constraint trigger dashboard_overview_bump_at_commit
after insert on public.dashboard_overview_revisions
deferrable initially deferred
for each row when (new.transaction_id <> 0)
execute function public.bump_dashboard_overview_revision();

-- These are the relations read by read_dashboard_inputs. Occurrences are not
-- part of the summary and keep their separate live lookup in the student list.
do $$
declare
  source_table text;
begin
  foreach source_table in array array[
    'class_councils',
    'class_council_imports',
    'class_council_classes',
    'class_council_enrollments',
    'class_council_student_snapshots',
    'students',
    'class_council_subjects',
    'class_council_interventions',
    'class_council_results',
    'class_council_behaviors',
    'class_council_grade_adjustments'
  ] loop
    execute format(
      'create trigger dashboard_overview_revision
        after insert or update or delete or truncate on public.%I
        for each statement execute function public.mark_dashboard_overview_dirty()',
      source_table
    );
  end loop;
end;
$$;

create function public.read_dashboard_overview_context()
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
      where current_import_id is not null and archived_at is null
    ), '[]'::jsonb),
    'revision', (select revision::text from public.dashboard_overview_revisions where transaction_id = 0)
  );
$$;
revoke all on function public.read_dashboard_overview_context() from public, anon, authenticated;
grant execute on function public.read_dashboard_overview_context() to service_role;

commit;
