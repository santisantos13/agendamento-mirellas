-- =====================================================================
-- VÁRIOS E-MAILS NO PAINEL (Mirella's Detail's)
-- Antes: só o "dono_id" entrava no painel.
-- Agora: entra todo usuário que estiver na tabela "membros" do lava-jato.
-- Rode UMA vez.
-- =====================================================================

-- 1) Quem pode acessar o painel de cada lava-jato
create table if not exists public.membros (
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (estabelecimento_id, usuario_id)  -- a mesma pessoa não entra 2x
);

alter table public.membros enable row level security;

-- Cada usuário só enxerga as próprias linhas (o painel usa isso para achar o lava-jato)
create policy "Usuario ve onde e membro" on public.membros
  for select using (usuario_id = auth.uid());

-- 2) Função curta para as regras: "o usuário logado é membro deste lava-jato?"
--    security definer = roda com permissão total, então não esbarra na RLS da própria tabela membros.
create or replace function public.sou_membro(p_estabelecimento_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membros m
    where m.estabelecimento_id = p_estabelecimento_id
      and m.usuario_id = auth.uid()
  );
$$;

-- 3) Troca as regras "é o dono?" por "é membro?"
drop policy "Dono edita seu estabelecimento" on public.estabelecimentos;
create policy "Membro edita seu estabelecimento" on public.estabelecimentos
  for update using (public.sou_membro(id)) with check (public.sou_membro(id));

drop policy "Dono gerencia seus servicos" on public.servicos;
create policy "Membro gerencia servicos" on public.servicos
  for all using (public.sou_membro(estabelecimento_id)) with check (public.sou_membro(estabelecimento_id));

drop policy "Dono gerencia horarios" on public.horarios_trabalho;
create policy "Membro gerencia horarios" on public.horarios_trabalho
  for all using (public.sou_membro(estabelecimento_id)) with check (public.sou_membro(estabelecimento_id));

drop policy "Dono gerencia folgas" on public.folgas;
create policy "Membro gerencia folgas" on public.folgas
  for all using (public.sou_membro(estabelecimento_id)) with check (public.sou_membro(estabelecimento_id));

drop policy "Dono gerencia agendamentos" on public.agendamentos;
create policy "Membro gerencia agendamentos" on public.agendamentos
  for all using (public.sou_membro(estabelecimento_id)) with check (public.sou_membro(estabelecimento_id));

-- 4) O dono atual vira o primeiro membro (ninguém perde acesso)
insert into public.membros (estabelecimento_id, usuario_id)
select id, dono_id from public.estabelecimentos
on conflict do nothing;

-- 5) Conferência
select e.nome, u.email
from public.membros m
join public.estabelecimentos e on e.id = m.estabelecimento_id
join auth.users u on u.id = m.usuario_id;
