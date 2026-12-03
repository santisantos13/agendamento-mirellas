-- =====================================================================
-- PREÇO POR TIPO DE VEÍCULO (Mirella's Detail's)
-- Rode UMA vez. Não apaga nada: só acrescenta colunas e atualiza funções.
-- =====================================================================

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
