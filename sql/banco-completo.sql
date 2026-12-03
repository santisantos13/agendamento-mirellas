-- =====================================================================
-- BANCO COMPLETO - Agendamento Mirella's Detail's
-- Junta, já na versão final, tudo o que foi rodado nas abas 01 a 12
-- do projeto do Brahier. Rode UMA vez, num projeto Supabase NOVO.
--
-- ANTES de rodar:
--   1) Authentication > Users > Add user > Create new user
--      (e-mail + senha do painel, marque "Auto Confirm User")
--   2) Troque SEU-EMAIL-AQUI (lá embaixo, parte 8) pelo e-mail criado
-- A parte 11 (preço por porte) vem por último porque usa os serviços
-- já cadastrados. É a mesma coisa do arquivo sql/precos-por-porte.sql.
-- A parte 12 (vários e-mails no painel) é o arquivo sql/membros.sql:
-- o dono da parte 7 vira o primeiro membro. Para dar acesso a mais
-- e-mails, use o bloco B de "Contato e acesso" (ou insira em membros).
-- A parte 13 liga o aviso ao vivo do painel (sql/aviso-ao-vivo.sql).
-- =====================================================================


-- ===== 1. ESTABELECIMENTOS =====
create table public.estabelecimentos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  slug text not null unique,
  whatsapp text not null,
  intervalo_minutos int not null default 30 check (intervalo_minutos > 0),
  dono_id uuid not null references auth.users(id),
  cor text not null default 'azul' check (cor in ('vermelho', 'azul', 'branco', 'amarelo')),
  telegram_chat_id bigint,
  criado_em timestamptz not null default now()
);

alter table public.estabelecimentos enable row level security;

create policy "Publico pode ver estabelecimentos"
  on public.estabelecimentos for select
  using (true);

create policy "Dono edita seu estabelecimento"
  on public.estabelecimentos for update
  using (auth.uid() = dono_id)
  with check (auth.uid() = dono_id);


-- ===== 2. SERVIÇOS =====
create table public.servicos (
  id uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  nome text not null,
  duracao_minutos int not null check (duracao_minutos > 0),
  preco numeric(10,2) check (preco >= 0),
  ativo boolean not null default true,
  ordem int not null default 0,
  criado_em timestamptz not null default now()
);

alter table public.servicos enable row level security;

create policy "Publico ve servicos ativos"
  on public.servicos for select
  using (ativo = true);

create policy "Dono gerencia seus servicos"
  on public.servicos for all
  using (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()))
  with check (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()));


-- ===== 3. HORÁRIOS DE TRABALHO E FOLGAS =====
create table public.horarios_trabalho (
  id uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 0 and 6),
  hora_inicio time not null,
  ultimo_inicio time not null,
  check (ultimo_inicio > hora_inicio)
);

create table public.folgas (
  id uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  data date not null,
  motivo text,
  unique (estabelecimento_id, data)
);

alter table public.horarios_trabalho enable row level security;
alter table public.folgas enable row level security;

create policy "Publico ve horarios" on public.horarios_trabalho for select using (true);
create policy "Publico ve folgas" on public.folgas for select using (true);

create policy "Dono gerencia horarios" on public.horarios_trabalho for all
  using (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()))
  with check (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()));

create policy "Dono gerencia folgas" on public.folgas for all
  using (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()))
  with check (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()));


-- ===== 4. AGENDAMENTOS (com a regra de não sobrepor) =====
create extension if not exists btree_gist with schema extensions;

create table public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  servico_id uuid not null references public.servicos(id),
  nome_cliente text not null,
  telefone text not null,
  inicio timestamptz not null,
  fim timestamptz not null,
  status text not null default 'confirmado' check (status in ('confirmado', 'cancelado')),
  criado_em timestamptz not null default now(),
  check (fim > inicio),
  exclude using gist (
    estabelecimento_id with =,
    tstzrange(inicio, fim) with &&
  ) where (status = 'confirmado')
);

alter table public.agendamentos enable row level security;

create policy "Dono gerencia agendamentos" on public.agendamentos for all
  using (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()))
  with check (estabelecimento_id in (select id from public.estabelecimentos where dono_id = auth.uid()));


-- ===== 5. FUNÇÕES USADAS PELO SITE DO CLIENTE =====
create or replace function public.horarios_ocupados(p_estabelecimento_id uuid, p_data date)
returns table (inicio timestamptz, fim timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.inicio, a.fim
  from public.agendamentos a
  where a.estabelecimento_id = p_estabelecimento_id
    and a.status = 'confirmado'
    and (a.inicio at time zone 'America/Sao_Paulo')::date = p_data
  order by a.inicio;
$$;

create or replace function public.criar_agendamento(
  p_servico_id uuid,
  p_inicio timestamptz,
  p_nome text,
  p_telefone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_servico public.servicos%rowtype;
  v_fim timestamptz;
  v_local timestamp;
  v_id uuid;
begin
  select * into v_servico from public.servicos where id = p_servico_id and ativo;
  if not found then
    raise exception 'Serviço não encontrado.';
  end if;

  if length(trim(p_nome)) < 2 then
    raise exception 'Informe seu nome.';
  end if;
  if length(regexp_replace(p_telefone, '\D', '', 'g')) < 10 then
    raise exception 'Telefone inválido. Use DDD + número.';
  end if;

  if p_inicio < now() then
    raise exception 'Esse horário já passou.';
  end if;

  v_fim := p_inicio + make_interval(mins => v_servico.duracao_minutos);
  v_local := p_inicio at time zone 'America/Sao_Paulo';

  if not exists (
    select 1 from public.horarios_trabalho h
    where h.estabelecimento_id = v_servico.estabelecimento_id
      and h.dia_semana = extract(dow from v_local)
      and h.hora_inicio <= v_local::time
      and h.ultimo_inicio >= v_local::time
  ) then
    raise exception 'Fora do horário de atendimento.';
  end if;

  if exists (
    select 1 from public.folgas f
    where f.estabelecimento_id = v_servico.estabelecimento_id
      and f.data = v_local::date
  ) then
    raise exception 'Fechado neste dia.';
  end if;

  insert into public.agendamentos (estabelecimento_id, servico_id, nome_cliente, telefone, inicio, fim)
  values (v_servico.estabelecimento_id, p_servico_id, trim(p_nome), p_telefone, p_inicio, v_fim)
  returning id into v_id;

  return v_id;

exception
  when exclusion_violation then
    raise exception 'Esse horário acabou de ser reservado. Escolha outro.';
end;
$$;


-- ===== 6. AVISO AUTOMÁTICO PELO TELEGRAM =====
-- Só envia quando existir o segredo 'telegram_token' no Vault
-- e o estabelecimento tiver telegram_chat_id. Sem isso, não faz nada.
create extension if not exists pg_net with schema extensions;

create or replace function public.avisar_telegram()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat_id bigint;
  v_token   text;
  v_servico text;
  v_texto   text;
begin
  select telegram_chat_id into v_chat_id
  from estabelecimentos
  where id = new.estabelecimento_id;

  if v_chat_id is null then
    return new;
  end if;

  select decrypted_secret into v_token
  from vault.decrypted_secrets
  where name = 'telegram_token';

  if v_token is null then
    return new;
  end if;

  select nome into v_servico
  from servicos
  where id = new.servico_id;

  v_texto := '🚗 Novo agendamento!' || chr(10) || chr(10)
    || 'Cliente: '  || new.nome_cliente || chr(10)
    || 'Telefone: ' || new.telefone     || chr(10)
    || 'Serviço: '  || coalesce(v_servico, '-') || chr(10)
    || 'Dia: '      || to_char(new.inicio at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || chr(10)
    || 'Horário: '  || to_char(new.inicio at time zone 'America/Sao_Paulo', 'HH24:MI')
    || ' às '       || to_char(new.fim    at time zone 'America/Sao_Paulo', 'HH24:MI');

  perform net.http_post(
    url     := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body    := jsonb_build_object('chat_id', v_chat_id, 'text', v_texto),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );

  return new;

exception when others then
  raise warning 'Falha ao avisar no Telegram: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists avisar_telegram_apos_agendar on public.agendamentos;

create trigger avisar_telegram_apos_agendar
after insert on public.agendamentos
for each row
execute function public.avisar_telegram();


-- ===== 7. O LAVA-JATO =====
insert into public.estabelecimentos (nome, slug, whatsapp, intervalo_minutos, cor, dono_id)
values (
  'Mirella''s Detail''s',
  'mirellas',
  '5531997171179',
  30,
  'azul',
  (select id from auth.users where email = 'SEU-EMAIL-AQUI')
);


-- ===== 8. SERVIÇOS (tabela de preços da Mirella's) =====
-- Preço = valor do carro de PEQUENO porte (o site mostra "a partir de").
-- Durações são estimativas: ajuste no painel.
insert into public.servicos (estabelecimento_id, nome, duracao_minutos, preco, ordem)
select e.id, v.nome, v.duracao, v.preco, v.ordem
from public.estabelecimentos e
cross join (values
  ('Ducha',                        30,  25, 1),
  ('Lavagem simples',              60,  60, 2),
  ('Lavagem completa',             90,  80, 3),
  ('Lavagem premium',             120, 100, 4),
  ('Aplicação de cera em pasta',   60,  40, 5),
  ('Lavagem de moto',              60,  50, 6),
  ('Lavagem de teto',              60, 100, 7),
  ('Lavagem de motor',             60, 120, 8),
  ('Lavagem de chassi',            90, 120, 9),
  ('Lavagem de estofados',        180, 220, 10)
) as v(nome, duracao, preco, ordem)
where e.slug = 'mirellas';


-- ===== 9. HORÁRIO: segunda (1) a sábado (6), das 08:00, último início 16:00 =====
insert into public.horarios_trabalho (estabelecimento_id, dia_semana, hora_inicio, ultimo_inicio)
select e.id, dia, '08:00'::time, '16:00'::time
from public.estabelecimentos e
cross join generate_series(1, 6) as dia
where e.slug = 'mirellas';


-- ===== 10. CONFERÊNCIA =====
select nome, slug, cor, dono_id from public.estabelecimentos;


-- ===== 11. PREÇO POR TIPO DE VEÍCULO (porte) =====

-- 1) Serviços: preço do porte médio e grande + para qual veículo serve.
--    A coluna "preco" que já existe continua sendo o preço do PEQUENO porte.
--    Se médio/grande ficarem vazios, o site usa o "preco" com "a partir de".
alter table public.servicos
  add column if not exists preco_medio  numeric(10,2) check (preco_medio  >= 0),
  add column if not exists preco_grande numeric(10,2) check (preco_grande >= 0),
  add column if not exists veiculo text not null default 'carro'
    check (veiculo in ('carro', 'moto'));

-- 2) Agendamentos: guarda o porte que o cliente escolheu.
alter table public.agendamentos
  add column if not exists porte text
    check (porte in ('pequeno', 'medio', 'grande', 'moto'));

-- 3) Preços do cardápio (pequeno já está na coluna preco).
update public.servicos set preco_medio = 30,  preco_grande = 40  where nome = 'Ducha';
update public.servicos set preco_medio = 70,  preco_grande = 80  where nome = 'Lavagem simples';
update public.servicos set preco_medio = 90,  preco_grande = 100 where nome = 'Lavagem completa';
update public.servicos set preco_medio = 110, preco_grande = 120 where nome = 'Lavagem premium';
update public.servicos set preco_medio = 50,  preco_grande = 60  where nome = 'Aplicação de cera em pasta';
update public.servicos set veiculo = 'moto' where nome = 'Lavagem de moto';

-- 4) Função de agendar: agora recebe o porte (p_porte).
--    Apaga a versão antiga de 4 parâmetros para não existirem duas.
drop function if exists public.criar_agendamento(uuid, timestamptz, text, text);

create or replace function public.criar_agendamento(
  p_servico_id uuid,
  p_inicio timestamptz,
  p_nome text,
  p_telefone text,
  p_porte text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_servico public.servicos%rowtype;
  v_fim timestamptz;
  v_local timestamp;
  v_porte text;
  v_id uuid;
begin
  select * into v_servico from public.servicos where id = p_servico_id and ativo;
  if not found then
    raise exception 'Serviço não encontrado.';
  end if;

  if length(trim(p_nome)) < 2 then
    raise exception 'Informe seu nome.';
  end if;
  if length(regexp_replace(p_telefone, '\D', '', 'g')) < 10 then
    raise exception 'Telefone inválido. Use DDD + número.';
  end if;

  -- Serviço de moto é sempre "moto"; nos de carro o porte é obrigatório.
  if v_servico.veiculo = 'moto' then
    v_porte := 'moto';
  elsif p_porte in ('pequeno', 'medio', 'grande') then
    v_porte := p_porte;
  else
    raise exception 'Escolha o porte do veículo.';
  end if;

  if p_inicio < now() then
    raise exception 'Esse horário já passou.';
  end if;

  v_fim := p_inicio + make_interval(mins => v_servico.duracao_minutos);
  v_local := p_inicio at time zone 'America/Sao_Paulo';

  if not exists (
    select 1 from public.horarios_trabalho h
    where h.estabelecimento_id = v_servico.estabelecimento_id
      and h.dia_semana = extract(dow from v_local)
      and h.hora_inicio <= v_local::time
      and h.ultimo_inicio >= v_local::time
  ) then
    raise exception 'Fora do horário de atendimento.';
  end if;

  if exists (
    select 1 from public.folgas f
    where f.estabelecimento_id = v_servico.estabelecimento_id
      and f.data = v_local::date
  ) then
    raise exception 'Fechado neste dia.';
  end if;

  insert into public.agendamentos (estabelecimento_id, servico_id, nome_cliente, telefone, inicio, fim, porte)
  values (v_servico.estabelecimento_id, p_servico_id, trim(p_nome), p_telefone, p_inicio, v_fim, v_porte)
  returning id into v_id;

  return v_id;

exception
  when exclusion_violation then
    raise exception 'Esse horário acabou de ser reservado. Escolha outro.';
end;
$$;

-- 5) Aviso do Telegram: mostra também o veículo.
create or replace function public.avisar_telegram()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat_id bigint;
  v_token   text;
  v_servico text;
  v_veiculo text;
  v_texto   text;
begin
  select telegram_chat_id into v_chat_id
  from estabelecimentos
  where id = new.estabelecimento_id;

  if v_chat_id is null then
    return new;
  end if;

  select decrypted_secret into v_token
  from vault.decrypted_secrets
  where name = 'telegram_token';

  if v_token is null then
    return new;
  end if;

  select nome into v_servico
  from servicos
  where id = new.servico_id;

  v_veiculo := case new.porte
    when 'pequeno' then 'Carro pequeno'
    when 'medio'   then 'Carro médio'
    when 'grande'  then 'Carro grande'
    when 'moto'    then 'Moto'
    else '-'
  end;

  v_texto := '🚗 Novo agendamento!' || chr(10) || chr(10)
    || 'Cliente: '  || new.nome_cliente || chr(10)
    || 'Telefone: ' || new.telefone     || chr(10)
    || 'Serviço: '  || coalesce(v_servico, '-') || chr(10)
    || 'Veículo: '  || v_veiculo || chr(10)
    || 'Dia: '      || to_char(new.inicio at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || chr(10)
    || 'Horário: '  || to_char(new.inicio at time zone 'America/Sao_Paulo', 'HH24:MI')
    || ' às '       || to_char(new.fim    at time zone 'America/Sao_Paulo', 'HH24:MI');

  perform net.http_post(
    url     := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body    := jsonb_build_object('chat_id', v_chat_id, 'text', v_texto),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );

  return new;

exception when others then
  raise warning 'Falha ao avisar no Telegram: %', sqlerrm;
  return new;
end;
$$;

-- 6) Conferência
select nome, veiculo, preco as pequeno, preco_medio as medio, preco_grande as grande
from public.servicos order by ordem;


-- ===== 12. VÁRIOS E-MAILS NO PAINEL (tabela membros) =====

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


-- ===== 13. AVISO AO VIVO NO PAINEL (Realtime) =====
alter publication supabase_realtime add table public.agendamentos;

-- Conferência: deve aparecer "agendamentos"
select tablename from pg_publication_tables where pubname = 'supabase_realtime';
