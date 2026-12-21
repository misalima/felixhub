-- Testes das funções de lotação de professores.
-- Executa tudo dentro de uma transação desfeita no final, sem alterar os dados locais.
begin;

do $$
declare
  actor uuid;
  open_council uuid := gen_random_uuid();
  final_council uuid := gen_random_uuid();
  completed_council uuid := gen_random_uuid();
  open_class uuid := gen_random_uuid();
  final_class uuid := gen_random_uuid();
  completed_class uuid := gen_random_uuid();
  open_subject uuid := gen_random_uuid();
  open_manual uuid := gen_random_uuid();
  final_subject uuid := gen_random_uuid();
  completed_subject uuid := gen_random_uuid();
  import_id uuid := gen_random_uuid();
  stale_import uuid := gen_random_uuid();
  failing_import uuid := gen_random_uuid();
  teacher uuid;
  version_before bigint;
  result jsonb;
  failed boolean;
  value text;
begin
  select id into actor from public.profiles where role = 'admin' and is_active order by id limit 1;
  if actor is null then
    raise exception 'Nenhum administrador ativo disponível para o teste.';
  end if;

  insert into public.class_councils (id, school_year, term, offering, meeting_date, status, created_by, council_kind)
  values
    (open_council, 2098, 4, 'regular', current_date, 'in_progress', actor, 'bimester'),
    (final_council, 2098, 4, 'regular', current_date, 'in_progress', actor, 'final'),
    (completed_council, 2098, 2, 'regular', current_date, 'completed', actor, 'bimester');

  insert into public.class_council_classes (id, council_id, official_code, display_name, grade_label, grade_level, shift, created_by)
  values
    (open_class, open_council, 'EMMAT1A', '1MA', '1ª série', 1, 'morning', actor),
    (final_class, final_council, 'EMMAT1A', '1MA', '1ª série', 1, 'morning', actor),
    (completed_class, completed_council, 'EMMAT1A', '1MA', '1ª série', 1, 'morning', actor);

  insert into public.class_council_subjects (id, council_class_id, normalized_name, display_name, teacher_name, created_by)
  values
    (open_subject, open_class, 'artes', 'ARTES', null, actor),
    (open_manual, open_class, 'biologia', 'BIOLOGIA', 'Nome Manual', actor),
    (final_subject, final_class, 'artes', 'ARTES', null, actor),
    (completed_subject, completed_class, 'artes', 'ARTES', null, actor);

  select teacher_source into value from public.class_council_subjects where id = open_manual;
  if value <> 'manual' then
    raise exception 'Nome preenchido deveria ser marcado como manual, obtido %', value;
  end if;

  version_before := public.current_teacher_assignment_version( 2098::smallint);
  insert into public.teacher_assignment_imports (id, school_year, source, file_format, original_file_name, base_version, created_by)
  values (import_id, 2098, 'sigeduc', 'pdf', 'teste.pdf', version_before, actor);

  result := public.confirm_teacher_assignment_import(import_id, actor, jsonb_build_object(
    'teachers', jsonb_build_array(jsonb_build_object(
      'key', 'new:PROFESSOR FICTICIO ALFA', 'id', null,
      'fullName', 'PROFESSOR FICTICIO ALFA', 'normalizedName', 'PROFESSOR FICTICIO ALFA', 'displayName', 'Alfinha'
    )),
    'assignments', jsonb_build_array(
      jsonb_build_object('classCode', 'EMMAT1A', 'subjectNormalizedName', 'artes', 'subjectDisplayName', 'ARTES',
        'teacherKey', 'new:PROFESSOR FICTICIO ALFA', 'componentStatus', 'ABERTA', 'workload', 1, 'source', 'sigeduc'),
      jsonb_build_object('classCode', 'EMMAT1A', 'subjectNormalizedName', 'biologia', 'subjectDisplayName', 'BIOLOGIA',
        'teacherKey', 'new:PROFESSOR FICTICIO ALFA', 'componentStatus', 'ABERTA', 'workload', 2, 'source', 'sigeduc')
    ),
    'removals', '[]'::jsonb,
    'subjectUpdates', jsonb_build_array(
      jsonb_build_object('subjectId', open_subject, 'teacherName', 'Alfinha', 'teacherKey', 'new:PROFESSOR FICTICIO ALFA', 'source', 'assignment', 'allowCompleted', false),
      jsonb_build_object('subjectId', final_subject, 'teacherName', 'Alfinha', 'teacherKey', 'new:PROFESSOR FICTICIO ALFA', 'source', 'assignment', 'allowCompleted', false)
    )
  ));

  select id into teacher from public.teachers where normalized_name = 'PROFESSOR FICTICIO ALFA';
  if teacher is null then raise exception 'Professor não foi criado.'; end if;
  if (select count(*) from public.teacher_assignments where school_year = 2098) <> 2 then
    raise exception 'Lotação não foi gravada.';
  end if;

  select teacher_name || '|' || teacher_source into value from public.class_council_subjects where id = open_subject;
  if value <> 'Alfinha|assignment' then raise exception 'Conselho aberto não recebeu o nome de exibição: %', value; end if;

  select teacher_name || '|' || teacher_source into value from public.class_council_subjects where id = final_subject;
  if value <> 'Alfinha|assignment' then raise exception 'Conselho final aberto não recebeu a lotação: %', value; end if;

  select coalesce(teacher_name, '') into value from public.class_council_subjects where id = completed_subject;
  if value <> '' then raise exception 'Conselho concluído foi alterado automaticamente: %', value; end if;

  select teacher_name into value from public.class_council_subjects where id = open_manual;
  if value <> 'Nome Manual' then raise exception 'Nome manual foi alterado: %', value; end if;

  if (select status from public.teacher_assignment_imports where id = import_id) <> 'confirmed' then
    raise exception 'Importação não ficou confirmada.';
  end if;

  failed := false;
  begin
    perform public.confirm_teacher_assignment_import(import_id, actor, '{}'::jsonb);
  exception when others then
    failed := sqlerrm like '%IMPORT_ALREADY_CONFIRMED%';
  end;
  if not failed then raise exception 'Confirmação repetida não foi recusada.'; end if;

  -- Prévia desatualizada.
  insert into public.teacher_assignment_imports (id, school_year, source, file_format, original_file_name, base_version, created_by)
  values (stale_import, 2098, 'sigeduc', 'pdf', 'antiga.pdf', public.current_teacher_assignment_version( 2098::smallint), actor);
  update public.class_council_subjects set teacher_name = 'Outro Nome' where id = open_manual;
  failed := false;
  begin
    perform public.confirm_teacher_assignment_import(stale_import, actor, '{}'::jsonb);
  exception when others then
    failed := sqlerrm like '%STALE_PREVIEW%';
  end;
  if not failed then raise exception 'Prévia desatualizada não foi recusada.'; end if;

  -- Falha no meio da transação não deixa gravação parcial.
  insert into public.teacher_assignment_imports (id, school_year, source, file_format, original_file_name, base_version, created_by)
  values (failing_import, 2098, 'template', 'xlsx', 'falha.xlsx', public.current_teacher_assignment_version( 2098::smallint), actor);
  failed := false;
  begin
    perform public.confirm_teacher_assignment_import(failing_import, actor, jsonb_build_object(
      'teachers', jsonb_build_array(jsonb_build_object(
        'key', 'new:PROFESSOR FICTICIO BETA', 'id', null,
        'fullName', 'PROFESSOR FICTICIO BETA', 'normalizedName', 'PROFESSOR FICTICIO BETA', 'displayName', 'Beta'
      )),
      'assignments', jsonb_build_array(jsonb_build_object(
        'classCode', 'EMMAT1B', 'subjectNormalizedName', 'artes', 'subjectDisplayName', 'ARTES',
        'teacherKey', 'new:PROFESSOR FICTICIO BETA', 'source', 'template'
      )),
      'subjectUpdates', jsonb_build_array(jsonb_build_object(
        'subjectId', gen_random_uuid(), 'teacherName', 'Beta', 'teacherKey', 'new:PROFESSOR FICTICIO BETA', 'source', 'assignment'
      ))
    ));
  exception when others then
    failed := true;
  end;
  if not failed then raise exception 'Falha esperada não ocorreu.'; end if;
  if exists (select 1 from public.teachers where normalized_name = 'PROFESSOR FICTICIO BETA')
     or exists (select 1 from public.teacher_assignments where school_year = 2098 and class_official_code = 'EMMAT1B')
     or (select status from public.teacher_assignment_imports where id = failing_import) <> 'preview' then
    raise exception 'A falha deixou gravação parcial.';
  end if;

  -- Alteração do nome de exibição alcança os nomes vindos da lotação nos conselhos abertos.
  perform public.apply_teacher_registry_changes(2098::smallint, public.current_teacher_assignment_version( 2098::smallint), actor, jsonb_build_object(
    'teachers', jsonb_build_array(jsonb_build_object('key', teacher, 'id', teacher, 'displayName', 'Alfa Editado'))
  ));
  select teacher_name into value from public.class_council_subjects where id = open_subject;
  if value <> 'Alfa Editado' then raise exception 'Nome de exibição não foi propagado: %', value; end if;
  select teacher_name into value from public.class_council_subjects where id = final_subject;
  if value <> 'Alfa Editado' then raise exception 'Nome de exibição não chegou ao conselho final: %', value; end if;

  -- Edição manual na turma marca o valor como manual.
  update public.class_council_subjects set teacher_name = 'Corrigido na Turma' where id = open_subject;
  select teacher_source into value from public.class_council_subjects where id = open_subject;
  if value <> 'manual' then raise exception 'Edição na turma não foi marcada como manual: %', value; end if;

  -- Aplicação explícita a conselho concluído.
  perform public.apply_teacher_registry_changes(2098::smallint, public.current_teacher_assignment_version( 2098::smallint), actor, jsonb_build_object(
    'subjectUpdates', jsonb_build_array(jsonb_build_object(
      'subjectId', completed_subject, 'teacherName', 'Alfa Editado', 'teacherKey', teacher, 'source', 'assignment', 'allowCompleted', true
    ))
  ));
  select teacher_name into value from public.class_council_subjects where id = completed_subject;
  if value <> 'Alfa Editado' then raise exception 'Aplicação explícita ao conselho concluído falhou: %', value; end if;

  -- Aplicação após importar desempenho preenche disciplinas vazias de conselho aberto.
  update public.class_council_subjects set teacher_name = null, teacher_source = null, teacher_id = null where id = final_subject;
  perform public.apply_teacher_assignments_to_council(final_council);
  select teacher_name || '|' || teacher_source into value from public.class_council_subjects where id = final_subject;
  if value <> 'Alfa Editado|assignment' then raise exception 'Aplicação após importação de desempenho falhou: %', value; end if;

  update public.class_council_subjects set teacher_name = null, teacher_source = null, teacher_id = null where id = completed_subject;
  if public.apply_teacher_assignments_to_council(completed_council) <> 0 then
    raise exception 'Aplicação automática alterou conselho concluído.';
  end if;

  -- A cópia do 4º bimestre para o conselho final preserva a origem do professor.
  insert into public.class_council_imports (id, council_id, version, status, original_file_name, original_file_path, file_size_bytes, file_sha256, created_by)
  values
    ('11111111-1111-4111-8111-111111111111', open_council, 1, 'confirmed', 'teste.xlsx', 'teste/teste.xlsx', 10, repeat('a', 64), actor),
    ('22222222-2222-4222-8222-222222222222', final_council, 1, 'confirmed', 'teste.xlsx', 'teste/teste.xlsx', 10, repeat('b', 64), actor);
  update public.class_councils set current_import_id = '11111111-1111-4111-8111-111111111111' where id = open_council;
  update public.class_councils set current_import_id = '22222222-2222-4222-8222-222222222222', closing_inheritance_completed_at = null where id = final_council;
  update public.class_council_subjects
  set teacher_name = 'Alfa Editado', teacher_source = 'assignment', teacher_id = teacher
  where id = open_subject;
  update public.class_council_subjects set teacher_name = null, teacher_source = null, teacher_id = null where id = final_subject;
  perform public.copy_fourth_term_decisions_to_closing_council(final_council);
  select teacher_name || '|' || coalesce(teacher_source, '') || '|' || coalesce(teacher_id::text, '') into value
  from public.class_council_subjects where id = final_subject;
  if value <> 'Alfa Editado|assignment|' || teacher::text then
    raise exception 'A herança do conselho final não preservou a origem da lotação: %', value;
  end if;

  -- Versão esperada desatualizada em alteração manual.
  failed := false;
  begin
    perform public.apply_teacher_registry_changes(2098::smallint, 1, actor, '{}'::jsonb);
  exception when others then
    failed := sqlerrm like '%STALE_PREVIEW%';
  end;
  if not failed then raise exception 'Alteração manual com versão antiga não foi recusada.'; end if;

  raise notice 'Testes de lotação de professores concluídos.';
end;
$$;

rollback;
