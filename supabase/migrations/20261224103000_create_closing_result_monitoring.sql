begin;

-- Monitoramento de resultados do Conselho Final vs. Mapa Geral de Notas do SAGEAL.

create table public.class_council_sageal_maps (
  id uuid primary key default gen_random_uuid(),
  council_id uuid not null references public.class_councils(id) on delete cascade,
  council_class_id uuid not null references public.class_council_classes(id) on delete cascade,
  official_code text not null check (btrim(official_code) <> ''),
  original_file_name text not null check (btrim(original_file_name) <> ''),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  source_generated_at timestamptz,
  student_count integer not null default 0 check (student_count >= 0),
  subject_count integer not null default 0 check (subject_count >= 0),
  upload_count integer not null default 1 check (upload_count > 0),
  parsed_data jsonb not null default '{}'::jsonb check (jsonb_typeof(parsed_data) = 'object'),
  uploaded_by uuid not null references public.profiles(id),
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (council_id, council_class_id)
);

create index class_council_sageal_maps_council_idx
  on public.class_council_sageal_maps (council_id, uploaded_at desc);

create table public.class_council_sageal_map_history (
  id uuid primary key default gen_random_uuid(),
  council_id uuid not null references public.class_councils(id) on delete cascade,
  council_class_id uuid not null references public.class_council_classes(id) on delete cascade,
  version integer not null check (version > 0),
  original_file_name text not null check (btrim(original_file_name) <> ''),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  source_generated_at timestamptz,
  student_count integer not null default 0 check (student_count >= 0),
  matched_student_count integer not null default 0 check (matched_student_count >= 0),
  divergent_student_count integer not null default 0 check (divergent_student_count >= 0),
  resolved_divergence_count integer not null default 0 check (resolved_divergence_count >= 0),
  uploaded_by uuid not null references public.profiles(id),
  uploaded_at timestamptz not null default now()
);

create index class_council_sageal_map_history_class_idx
  on public.class_council_sageal_map_history (council_id, council_class_id, uploaded_at desc);

create table public.class_council_monitoring_divergences (
  id uuid primary key default gen_random_uuid(),
  council_id uuid not null references public.class_councils(id) on delete cascade,
  council_class_id uuid not null references public.class_council_classes(id) on delete cascade,
  enrollment_id uuid references public.class_council_enrollments(id) on delete cascade,
  subject_id uuid references public.class_council_subjects(id) on delete cascade,
  divergence_key text not null check (btrim(divergence_key) <> ''),
  status text not null default 'pending_entry'
    check (status in ('pending_entry', 'corrected', 'review_decision')),
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (council_id, council_class_id, divergence_key)
);

create index class_council_monitoring_divergences_council_idx
  on public.class_council_monitoring_divergences (council_id, council_class_id);

comment on table public.class_council_sageal_maps is
  'Último Mapa Geral de Notas do SAGEAL enviado por turma para monitoramento do Conselho Final.';
comment on table public.class_council_sageal_map_history is
  'Histórico de envios do Mapa Geral de Notas do SAGEAL por turma.';
comment on table public.class_council_monitoring_divergences is
  'Estado marcado pela equipe para cada divergência ativa entre o Conselho Final e o SAGEAL.';

create trigger class_council_sageal_maps_set_updated_at
before update on public.class_council_sageal_maps
for each row execute function public.class_council_set_updated_at();

create trigger class_council_monitoring_divergences_set_updated_at
before update on public.class_council_monitoring_divergences
for each row execute function public.class_council_set_updated_at();

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'class_council_sageal_maps',
    'class_council_sageal_map_history',
    'class_council_monitoring_divergences'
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

commit;
