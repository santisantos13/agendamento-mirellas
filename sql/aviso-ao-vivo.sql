-- =====================================================================
-- AVISO AO VIVO NO PAINEL (Supabase Realtime)
-- Liga o "tempo real" na tabela agendamentos: quando entra um agendamento novo,
-- o banco avisa na hora o painel que estiver aberto.
-- As regras de RLS continuam valendo: cada painel só recebe os do próprio lava-jato.
-- Rode UMA vez.
-- =====================================================================
alter publication supabase_realtime add table public.agendamentos;

-- Conferência: deve aparecer "agendamentos"
select tablename from pg_publication_tables where pubname = 'supabase_realtime';
