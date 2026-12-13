begin;

-- Permite diferenciar, na tabela de ajustes de nota do 4º bimestre, entre:
--   * 'approve': ajuste para aprovar diretamente na disciplina (padrão)
--   * 'allow_final_exam': liberação pelo conselho para o estudante fazer a
--     recuperação final mesmo com soma abaixo do piso (12 pontos)

alter table public.class_council_grade_adjustments
  add column if not exists adjustment_type text not null default 'approve'
    check (adjustment_type in ('approve', 'allow_final_exam'));

comment on column public.class_council_grade_adjustments.adjustment_type is
  'Tipo de ajuste deliberado no 4º bimestre: approve (aprovação direta) ou allow_final_exam (liberação de recuperação final mesmo abaixo de 12 pts).';

commit;
