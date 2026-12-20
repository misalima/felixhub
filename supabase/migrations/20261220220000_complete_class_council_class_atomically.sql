begin;

create function public.complete_class_council_class(
  p_council_id uuid,
  p_class_id uuid,
  p_actor_id uuid
)
returns table (id uuid, status text, completed_at timestamptz)
language plpgsql
set search_path = ''
as $$
declare
  current_status text;
begin
  select c.status into current_status
  from public.class_council_classes c
  join public.class_councils council on council.id = c.council_id
  where c.id = p_class_id
    and c.council_id = p_council_id
    and council.archived_at is null
  for no key update of c;

  if not found then
    raise sqlstate 'PT404' using message = 'Turma não encontrada.', detail = 'not_found';
  end if;

  if current_status = 'completed' then
    raise sqlstate 'PT409' using message = 'A turma concluída está disponível somente para leitura.', detail = 'class_read_only';
  end if;

  if not exists (
    select 1 from public.class_council_participants p where p.council_class_id = p_class_id
  ) then
    raise sqlstate 'PT409' using message = 'Adicione pelo menos um participante antes de concluir a turma.', detail = 'participant_required';
  end if;

  update public.class_council_classes c
  set status = 'completed', completed_by = p_actor_id, updated_by = p_actor_id
  where c.id = p_class_id
  returning c.id, c.status, c.completed_at into id, status, completed_at;

  insert into public.class_council_audit_log (
    council_id, council_class_id, actor_id, event_type, entity_type, entity_id
  ) values (p_council_id, p_class_id, p_actor_id, 'class_completed', 'class', p_class_id);

  return next;
end;
$$;

revoke all on function public.complete_class_council_class(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_class_council_class(uuid, uuid, uuid) to service_role;

commit;
