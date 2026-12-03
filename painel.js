// Conexão com o Supabase (a mesma chave pública do site do cliente)
const SUPABASE_URL = 'https://lkltwzsufhljyckrhqca.supabase.co';
const SUPABASE_KEY = 'sb_publishable_ad8KPNtgy97W0xQawAlT1g_CYXHpVcY';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Ícone de balão de conversa (SVG = desenho feito com código, fica nítido em qualquer tamanho)
const ICONE_CHAT = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.5 8.5 0 0 1-.9-3.8 8.4 8.4 0 0 1 8.4-8.5 8.4 8.4 0 0 1 8.6 8.5z"/></svg>';

const ICONE_CALENDARIO = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
const ICONE_LIXEIRA = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';

// Lava-jato de quem está logado
let estabelecimento = null;

// Mostra uma tela e esconde as outras (igual ao app.js)
function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((tela) => tela.classList.remove('ativa'));
  document.querySelector(`#${id}`).classList.add('ativa');
  window.scrollTo(0, 0);
}

// Ao abrir a página: já está logado? Vai direto pro painel.
async function iniciar() {
  const { data } = await db.auth.getSession();

  if (data.session) {
    await abrirPainel(data.session.user);
  } else {
    mostrarTela('tela-login');
  }
}

// Busca o lava-jato do qual o usuário logado é MEMBRO (tabela membros) e mostra o painel.
// Vários e-mails podem ter acesso ao mesmo lava-jato (ex.: a dona e o suporte).
async function abrirPainel(usuario) {
  const { data: membro, error } = await db
    .from('membros')
    .select('estabelecimentos(id, nome, slug, cor)') // "junta" os dados do lava-jato
    .eq('usuario_id', usuario.id)
    .limit(1)
    .single();
  const data = membro?.estabelecimentos; // ?. = se membro for null, não dá erro

  if (error) {
    console.error(error);
    await db.auth.signOut();
    // PGRST116 = "nenhuma linha encontrada": o usuário não tem acesso a nenhum lava-jato.
    // Qualquer outro erro é problema na consulta (ex.: coluna que não existe no banco).
    mostrarErro(error.code === 'PGRST116'
      ? 'Este e-mail não tem acesso a nenhum lava-jato.'
      : `Erro ao carregar o lava-jato: ${error.message}`);
    mostrarTela('tela-login');
    return;
  }

  estabelecimento = data;
  document.querySelector('#painel-nome').textContent = estabelecimento.nome;

  aplicarCor(estabelecimento.cor);

  // Perfil: e-mail de quem entrou e a inicial do lava-jato no avatar
  document.querySelectorAll('.perfil-email').forEach((el) => (el.textContent = usuario.email));
  document.querySelector('#perfil-avatar').textContent = estabelecimento.nome.charAt(0).toUpperCase();
  mostrarTela('tela-painel');
  carregarAgenda();
  carregarServicos();
  carregarSemana();
  carregarFolgas();
  ouvirAgendamentosNovos(); // aviso ao vivo (fim do arquivo)
}

function mostrarErro(texto) {
  const erro = document.querySelector('#login-erro');
  erro.textContent = texto;
  erro.classList.remove('escondido');
}

// Formulário de login
document.querySelector('#form-login').addEventListener('submit', async (evento) => {
  evento.preventDefault(); // não recarrega a página

  const botao = document.querySelector('#botao-entrar');
  botao.disabled = true;
  botao.textContent = 'Entrando...';

  const { data, error } = await db.auth.signInWithPassword({
    email: document.querySelector('#login-email').value.trim(),
    password: document.querySelector('#login-senha').value,
  });

  botao.disabled = false;
  botao.textContent = 'Entrar';

  if (error) {
    console.error(error);
    mostrarErro('E-mail ou senha incorretos.');
    return;
  }

  document.querySelector('#login-erro').classList.add('escondido');
  await abrirPainel(data.user);
});

// Olhinho da senha: troca o tipo do campo entre "password" (bolinhas) e "text" (visível)
document.querySelector('#botao-ver-senha').addEventListener('click', (evento) => {
  evento.preventDefault(); // o botão está dentro de um <label>: evita efeitos extras
  const campo = document.querySelector('#login-senha');
  const botao = evento.currentTarget;
  const mostrar = campo.type === 'password';

  campo.type = mostrar ? 'text' : 'password';
  botao.classList.toggle('mostrando', mostrar);
  botao.setAttribute('aria-label', mostrar ? 'Esconder senha' : 'Mostrar senha');
  botao.title = botao.getAttribute('aria-label');
  campo.focus(); // continua digitando de onde parou
});

// Botão Sair
// ===== COR DO SITE =====
// Aplica a cor (o CSS faz o resto) e marca a bolinha escolhida
function aplicarCor(cor) {
  document.documentElement.dataset.cor = cor || 'vermelho';
  document.querySelectorAll('.cor-opcao').forEach((bolinha) => {
    bolinha.classList.toggle('ativa', bolinha.dataset.cor === document.documentElement.dataset.cor);
  });
}

document.querySelectorAll('.cor-opcao').forEach((bolinha) => {
  bolinha.addEventListener('click', async () => {
    const corAnterior = estabelecimento.cor;
    aplicarCor(bolinha.dataset.cor); // muda na hora, sem esperar o banco

    const { error } = await db
      .from('estabelecimentos')
      .update({ cor: bolinha.dataset.cor })
      .eq('id', estabelecimento.id);

    if (error) {
      console.error(error);
      aplicarCor(corAnterior); // deu erro: volta a cor de antes
      alert('Não foi possível salvar a cor.');
      return;
    }
    estabelecimento.cor = bolinha.dataset.cor;
  });
});

// Fecha o menu do perfil ao clicar fora dele
document.addEventListener('click', (evento) => {
  const perfil = document.querySelector('#perfil');
  if (perfil.open && !perfil.contains(evento.target)) perfil.open = false;
});

document.querySelector('#botao-sair').addEventListener('click', async () => {
  document.querySelector('#perfil').open = false;
  pararDeOuvir(); // saiu da conta: para de receber avisos
  await db.auth.signOut();
  document.querySelector('#login-senha').value = '';
  mostrarTela('tela-login');
});

// ===== AGENDA DO DIA =====

// Data no formato do banco: "2026-12-02" (mesmo truque do app.js)
function isoDia(data) {
  return data.toLocaleDateString('sv-SE');
}

// Hora "09:00" a partir do texto do banco
function formatarHora(texto) {
  return new Date(texto).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// Dia que está aparecendo na agenda (começa em hoje)
let diaAgenda = new Date();

// Avança ou volta dias: mudarDia(1) = amanhã, mudarDia(-1) = ontem
function mudarDia(quantidade) {
  diaAgenda.setDate(diaAgenda.getDate() + quantidade);
  carregarAgenda();
}

document.querySelector('#dia-anterior').addEventListener('click', () => mudarDia(-1));
document.querySelector('#dia-seguinte').addEventListener('click', () => mudarDia(1));
document.querySelector('#botao-hoje').addEventListener('click', () => {
  diaAgenda = new Date();
  carregarAgenda();
});

async function carregarAgenda() {
  // O calendário acompanha o dia escolhido (se mudou de mês, mostra o mês novo)
  mesAgenda = new Date(diaAgenda.getFullYear(), diaAgenda.getMonth(), 1);
  desenharCalendarioAgenda();

  const lista = document.querySelector('#lista-agenda');
  lista.innerHTML = '<p class="aviso">Carregando agenda...</p>';

  document.querySelector('#agenda-titulo').textContent = diaAgenda.toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long'
  });

  // Intervalo do dia inteiro, no horário de Brasília
  const dia = isoDia(diaAgenda);
  const amanha = new Date(diaAgenda);
  amanha.setDate(amanha.getDate() + 1);

  const { data: agendamentos, error } = await db
    .from('agendamentos')
    .select('id, inicio, fim, nome_cliente, telefone, status, porte, servicos(nome, preco, preco_medio, preco_grande)') // servicos(...) = "junta" dados do serviço
    .eq('estabelecimento_id', estabelecimento.id)
    .gte('inicio', `${dia}T00:00:00-03:00`)            // a partir de 00:00 deste dia
    .lt('inicio', `${isoDia(amanha)}T00:00:00-03:00`)  // antes de 00:00 do dia seguinte
    .order('inicio');

  if (error) {
    console.error(error);
    lista.innerHTML = '<p class="erro">Erro ao carregar a agenda.</p>';
    return;
  }

  atualizarResumo(agendamentos);

  if (agendamentos.length === 0) {
    lista.innerHTML = `
      <div class="agenda-vazia">
        ${ICONE_CALENDARIO}
        <strong>Nenhum agendamento neste dia</strong>
        <span>Quando um cliente marcar pelo site, ele aparece aqui.</span>
      </div>`;
    return;
  }

  lista.innerHTML = '';
  agendamentos.forEach((ag) => lista.appendChild(criarCartao(ag)));
}

// ===== RESUMO DO DIA (os 4 cartões do topo) =====
async function atualizarResumo(agendamentos) {
  const confirmados = agendamentos.filter((ag) => ag.status === 'confirmado');

  // 1) Quantos no dia
  document.querySelector('#kpi-dia').textContent = confirmados.length;

  // 2) Próximo cliente: o primeiro que ainda não começou (se o dia for hoje)
  const agora = new Date();
  const proximo = confirmados.find((ag) => new Date(ag.inicio) > agora);
  document.querySelector('#kpi-proximo').textContent = proximo ? formatarHora(proximo.inicio) : '–';
  document.querySelector('#kpi-proximo-nome').textContent = proximo ? proximo.nome_cliente : 'Ninguém mais neste dia';

  // 3) Previsão em R$: soma os preços (reduce = "acumula" um valor percorrendo a lista)
  const total = confirmados.reduce((soma, ag) => soma + Number(precoDoAgendamento(ag) || 0), 0);
  valorDoDia = total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  mostrarValorDoDia(); // respeita o olhinho (pode estar escondido)

  // 4) Na semana (domingo a sábado da semana do dia escolhido)
  const domingo = new Date(diaAgenda.getFullYear(), diaAgenda.getMonth(), diaAgenda.getDate() - diaAgenda.getDay());
  const proximoDomingo = new Date(domingo.getFullYear(), domingo.getMonth(), domingo.getDate() + 7);
  const { count } = await db
    .from('agendamentos')
    .select('id', { count: 'exact', head: true }) // só conta, não traz as linhas
    .eq('estabelecimento_id', estabelecimento.id)
    .eq('status', 'confirmado')
    .gte('inicio', `${isoDia(domingo)}T00:00:00-03:00`)
    .lt('inicio', `${isoDia(proximoDomingo)}T00:00:00-03:00`);
  document.querySelector('#kpi-semana').textContent = count ?? '–';
}

// ===== CALENDÁRIO DA AGENDA =====

// Mês que o calendário está mostrando (sempre o dia 1 daquele mês)
let mesAgenda = new Date();

document.querySelector('#agenda-mes-anterior').addEventListener('click', () => {
  mesAgenda.setMonth(mesAgenda.getMonth() - 1);
  desenharCalendarioAgenda();
});

document.querySelector('#agenda-mes-seguinte').addEventListener('click', () => {
  mesAgenda.setMonth(mesAgenda.getMonth() + 1);
  desenharCalendarioAgenda();
});

async function desenharCalendarioAgenda() {
  const ano = mesAgenda.getFullYear();
  const mes = mesAgenda.getMonth(); // 0 = janeiro ... 11 = dezembro

  document.querySelector('#agenda-mes-titulo').textContent =
    mesAgenda.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  // Busca só o "inicio" dos agendamentos confirmados do mês, para marcar os dias
  const primeiro = new Date(ano, mes, 1);
  const proximoMes = new Date(ano, mes + 1, 1);
  const { data } = await db
    .from('agendamentos')
    .select('inicio')
    .eq('estabelecimento_id', estabelecimento.id)
    .eq('status', 'confirmado')
    .gte('inicio', `${isoDia(primeiro)}T00:00:00-03:00`)
    .lt('inicio', `${isoDia(proximoMes)}T00:00:00-03:00`);

  // Set = lista sem repetição: "2026-12-04", "2026-12-10"...
  const diasComAgendamento = new Set((data || []).map((ag) => isoDia(new Date(ag.inicio))));

  const grade = document.querySelector('#agenda-calendario-grade');
  grade.innerHTML = '';

  // Espaços vazios antes do dia 1 (ex.: se o dia 1 cai numa terça, 2 espaços)
  for (let i = 0; i < primeiro.getDay(); i++) {
    grade.appendChild(document.createElement('span'));
  }

  const totalDias = new Date(ano, mes + 1, 0).getDate(); // "dia 0" do mês seguinte = último dia deste
  const hoje = isoDia(new Date());

  for (let dia = 1; dia <= totalDias; dia++) {
    const data = new Date(ano, mes, dia);
    const iso = isoDia(data);

    const botao = document.createElement('button');
    botao.className = 'cal-dia';
    botao.textContent = dia;
    if (iso === hoje) botao.classList.add('hoje');
    if (iso === isoDia(diaAgenda)) botao.classList.add('selecionado');
    if (diasComAgendamento.has(iso)) botao.classList.add('tem-agendamento');

    botao.addEventListener('click', () => {
      diaAgenda = data;
      carregarAgenda();
    });

    grade.appendChild(botao);
  }
}

// Nome de cada porte, como aparece no cartão da agenda
const NOMES_PORTE = { pequeno: 'Carro pequeno', medio: 'Carro médio', grande: 'Carro grande', moto: 'Moto' };

// Preço que vale para este agendamento (depende do porte que o cliente escolheu)
function precoDoAgendamento(ag) {
  const s = ag.servicos;
  if (ag.porte === 'medio' && s.preco_medio !== null) return s.preco_medio;
  if (ag.porte === 'grande' && s.preco_grande !== null) return s.preco_grande;
  return s.preco;
}

// Monta o cartão de um agendamento
function criarCartao(ag) {
  const cartao = document.createElement('div');
  cartao.className = 'agendamento';
  if (ag.status === 'cancelado') cartao.classList.add('cancelado');

  // Link do WhatsApp do cliente (55 = Brasil)
  const numero = ag.telefone.replace(/\D/g, '');
  const whatsapp = numero.length <= 11 ? `55${numero}` : numero;

  // textContent (e não innerHTML) para o nome do cliente: evita que alguém
  // digite código HTML no nome e ele seja executado no painel
  cartao.innerHTML = `
    <div class="agendamento-hora">${formatarHora(ag.inicio)}<span>${formatarHora(ag.fim)}</span></div>
    <div class="agendamento-info">
      <strong class="ag-nome"></strong>
      <span class="ag-servico"></span>
      <a class="ag-whatsapp" target="_blank">${ICONE_CHAT} WhatsApp</a>
    </div>`;
  cartao.querySelector('.ag-nome').textContent = ag.nome_cliente;
  // Ex.: "Lavagem completa · Carro médio"
  const servicoEPorte = ag.porte ? `${ag.servicos.nome} · ${NOMES_PORTE[ag.porte]}` : ag.servicos.nome;
  cartao.querySelector('.ag-servico').textContent =
    ag.status === 'cancelado' ? `${servicoEPorte} · cancelado` : servicoEPorte;
  cartao.querySelector('a').href = `https://wa.me/${whatsapp}`;

  // Só agendamentos confirmados têm o botão Cancelar
  if (ag.status === 'confirmado') {
    const botao = document.createElement('button');
    botao.className = 'botao-cancelar';
    botao.textContent = 'Cancelar';
    botao.addEventListener('click', () => cancelar(ag));
    cartao.appendChild(botao);
  }

  return cartao;
}

// Cancela: não apaga, só muda o status (fica no histórico e libera o horário)
async function cancelar(ag) {
  const certeza = confirm(`Cancelar o horário de ${ag.nome_cliente} às ${formatarHora(ag.inicio)}?`);
  if (!certeza) return;

  const { error } = await db
    .from('agendamentos')
    .update({ status: 'cancelado' })
    .eq('id', ag.id);

  if (error) {
    console.error(error);
    alert('Não foi possível cancelar. Tente de novo.');
    return;
  }

  carregarAgenda(); // recarrega a lista já atualizada
}

// ===== ABAS =====
// Cada aba tem data-aba="id-da-seção". Clicou: mostra aquela seção e esconde as outras.
document.querySelectorAll('.aba').forEach((aba) => {
  aba.addEventListener('click', () => {
    document.querySelectorAll('.aba').forEach((a) => a.classList.remove('ativa'));
    document.querySelectorAll('.secao').forEach((secao) => secao.classList.add('escondido'));

    aba.classList.add('ativa');
    document.querySelector(`#${aba.dataset.aba}`).classList.remove('escondido');
  });
});

// ===== SERVIÇOS =====

async function carregarServicos() {
  const lista = document.querySelector('#lista-editar-servicos');
  lista.innerHTML = '<p class="aviso">Carregando serviços...</p>';

  // Quem tem acesso ao painel vê também os inativos (a regra de RLS de membro permite)
  const { data: servicos, error } = await db
    .from('servicos')
    .select('id, nome, duracao_minutos, preco, preco_medio, preco_grande, veiculo, ordem, ativo')
    .eq('estabelecimento_id', estabelecimento.id)
    .order('ordem');

  if (error) {
    console.error(error);
    lista.innerHTML = '<p class="erro">Erro ao carregar os serviços.</p>';
    return;
  }

  lista.innerHTML = '';
  servicos.forEach((servico) => lista.appendChild(criarFormServico(servico)));
  atualizarPosicoes();
}

// Mostra "1º, 2º..." e desativa a seta de subir do primeiro e a de descer do último
function atualizarPosicoes() {
  const cartoes = [...document.querySelector('#lista-editar-servicos').children]; // [...] = vira lista normal
  cartoes.forEach((cartao, indice) => {
    cartao.querySelector('.sc-posicao').textContent = `${indice + 1}º`;
    cartao.querySelector('[data-direcao="-1"]').disabled = indice === 0;
    cartao.querySelector('[data-direcao="1"]').disabled = indice === cartoes.length - 1;
  });
}

// Troca o cartão de lugar com o vizinho de cima (-1) ou de baixo (+1)
async function moverServico(cartao, direcao) {
  const lista = document.querySelector('#lista-editar-servicos');
  const vizinho = direcao < 0 ? cartao.previousElementSibling : cartao.nextElementSibling;
  if (!vizinho) return;

  // insertBefore(a, b) = coloca "a" logo antes de "b"
  if (direcao < 0) lista.insertBefore(cartao, vizinho);
  else lista.insertBefore(vizinho, cartao);

  await salvarOrdem();
}

// A ordem na tela vira a ordem no banco: 1º, 2º, 3º...
async function salvarOrdem() {
  const cartoes = [...document.querySelector('#lista-editar-servicos').children];
  const tarefas = [];

  cartoes.forEach((cartao, indice) => {
    const servico = cartao.servico;
    const novaOrdem = indice + 1;
    if (servico.ordem === novaOrdem) return; // não mudou: não precisa salvar

    servico.ordem = novaOrdem;
    if (servico.id) {
      tarefas.push(db.from('servicos').update({ ordem: novaOrdem }).eq('id', servico.id));
    }
  });

  atualizarPosicoes();

  const respostas = await Promise.all(tarefas);
  const falhou = respostas.find((r) => r.error);
  if (falhou) {
    console.error(falhou.error);
    alert('Não foi possível salvar a nova ordem. Recarregue a página.');
  }
}

// "1 hora", "30 min", "1h 30min" (mesma função do app.js)
function formatarDuracao(minutos) {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} min`;
  if (resto === 0) return horas === 1 ? '1 hora' : `${horas} horas`;
  return `${horas}h ${resto}min`;
}

// "R$ 40,00" ou "a consultar" (mesma função do app.js)
function formatarPreco(preco) {
  if (preco === null || preco === '') return 'a consultar';
  return Number(preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const ICONE_CARRO = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>';
const ICONE_SETA = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

// Monta o cartão de UM serviço. Sem "servico.id" = serviço novo.
// <details> = elemento do HTML que abre e fecha sozinho ao clicar no <summary>, sem JS!
function criarFormServico(servico) {
  const cartao = document.createElement('details');
  cartao.className = 'servico-cartao';
  cartao.innerHTML = `
    <summary>
      <span class="servico-cartao-icone">${ICONE_CARRO}<span class="sc-posicao"></span></span>
      <span class="servico-cartao-texto">
        <strong class="sc-nome"></strong>
        <span class="sc-detalhe"></span>
      </span>
      <span class="selo sc-selo"></span>
      <!-- Setas para mudar a posição na lista do site -->
      <span class="sc-mover">
        <button type="button" class="botao-mover" data-direcao="-1" aria-label="Subir" title="Subir na lista"><svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg></button>
        <button type="button" class="botao-mover" data-direcao="1" aria-label="Descer" title="Descer na lista"><svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      </span>
      <span class="servico-cartao-seta">${ICONE_SETA}</span>
    </summary>

    <form class="servico-form">
      <label class="mini-campo">Nome
        <input name="nome" required maxlength="60">
      </label>
      <div class="form-linha">
        <label class="mini-campo">Duração (min)
          <input name="duracao" type="number" min="5" step="5" required>
        </label>
        <label class="mini-campo">Veículo
          <select name="veiculo">
            <option value="carro">Carro</option>
            <option value="moto">Moto</option>
          </select>
        </label>
      </div>
      <!-- Preço por porte. Moto usa só o "Pequeno". Médio e grande vazios = o site mostra "a partir de" -->
      <div class="form-linha form-linha-precos">
        <label class="mini-campo">Pequeno (R$)
          <input name="preco" type="number" min="0" step="0.01" placeholder="a consultar">
        </label>
        <label class="mini-campo">Médio (R$)
          <input name="preco_medio" type="number" min="0" step="0.01" placeholder="igual">
        </label>
        <label class="mini-campo">Grande (R$)
          <input name="preco_grande" type="number" min="0" step="0.01" placeholder="igual">
        </label>
      </div>
      <div class="form-rodape">
        <label class="interruptor">
          <input name="ativo" type="checkbox">
          <span class="interruptor-trilho"></span>
        </label>
        <span class="interruptor-rotulo">Aparece no site</span>
        <span class="form-status"></span>
        <button type="button" class="botao-icone botao-excluir" aria-label="Excluir serviço" title="Excluir serviço">${ICONE_LIXEIRA}</button>
        <button type="submit" class="botao-principal">Salvar</button>
      </div>
    </form>`;

  const form = cartao.querySelector('form');

  // Preenche com .value (seguro, igual ao textContent)
  form.elements.nome.value = servico.nome;
  form.elements.duracao.value = servico.duracao_minutos;
  form.elements.preco.value = servico.preco ?? ''; // ?? = se for null, usa ''
  form.elements.preco_medio.value = servico.preco_medio ?? '';
  form.elements.preco_grande.value = servico.preco_grande ?? '';
  form.elements.veiculo.value = servico.veiculo || 'carro';
  form.elements.ativo.checked = servico.ativo;
  atualizarResumoServico(cartao, servico);

  form.addEventListener('submit', (evento) => {
    evento.preventDefault();
    salvarServico(cartao, servico);
  });

  cartao.querySelector('.botao-excluir').addEventListener('click', () => excluirServico(cartao, servico));

  // Guarda o serviço "dentro" do elemento, para a função de ordem encontrar depois
  cartao.servico = servico;

  cartao.querySelectorAll('.botao-mover').forEach((botao) => {
    botao.addEventListener('click', (evento) => {
      evento.preventDefault(); // não deixa o clique abrir/fechar o cartão
      moverServico(cartao, Number(botao.dataset.direcao));
    });
  });

  return cartao;
}

// Exclui o serviço. Se ele já tem agendamentos, NÃO apaga (o histórico quebraria):
// só oculta do site.
async function excluirServico(cartao, servico) {
  const nome = servico.nome || 'este serviço';
  if (!confirm(`Excluir "${nome}"? Essa ação não pode ser desfeita.`)) return;

  // Serviço novo que nem foi salvo: é só tirar da tela
  if (!servico.id) {
    cartao.remove();
    atualizarPosicoes();
    return;
  }

  // Conta quantos agendamentos usam este serviço
  // (head: true = não traz as linhas, só a contagem)
  const { count, error: erroContagem } = await db
    .from('agendamentos')
    .select('id', { count: 'exact', head: true })
    .eq('servico_id', servico.id);

  if (erroContagem) {
    console.error(erroContagem);
    alert('Não foi possível excluir. Tente de novo.');
    return;
  }

  if (count > 0) {
    await db.from('servicos').update({ ativo: false }).eq('id', servico.id);
    servico.ativo = false;
    cartao.querySelector('input[name="ativo"]').checked = false;
    atualizarResumoServico(cartao, servico);
    alert(`"${nome}" já tem ${count} agendamento(s) no histórico, então não pode ser apagado.\nEle foi OCULTADO: não aparece mais no site, mas o histórico continua.`);
    return;
  }

  const { error } = await db.from('servicos').delete().eq('id', servico.id);

  if (error) {
    console.error(error);
    alert('Não foi possível excluir. Tente de novo.');
    return;
  }

  cartao.remove();
  salvarOrdem(); // fecha o "buraco" na numeração
}

// "R$ 25,00 / R$ 30,00 / R$ 40,00" quando tem preço por porte; senão, só o preço
function resumoPrecos(servico) {
  if (servico.preco_medio == null && servico.preco_grande == null) return formatarPreco(servico.preco);
  const medio = servico.preco_medio ?? servico.preco;
  const grande = servico.preco_grande ?? servico.preco;
  return [servico.preco, medio, grande].map(formatarPreco).join(' / ');
}

// Atualiza a parte de cima do cartão (nome, "1 hora · R$ 40,00" e o selo)
function atualizarResumoServico(cartao, servico) {
  cartao.querySelector('.sc-nome').textContent = servico.nome || 'Novo serviço';
  cartao.querySelector('.sc-detalhe').textContent =
    `${formatarDuracao(servico.duracao_minutos)} · ${resumoPrecos(servico)}`;

  const selo = cartao.querySelector('.sc-selo');
  selo.textContent = servico.ativo ? 'No site' : 'Oculto';
  selo.classList.toggle('selo-apagado', !servico.ativo);
  cartao.classList.toggle('inativo', !servico.ativo);
}

async function salvarServico(cartao, servico) {
  const form = cartao.querySelector('form');
  const status = form.querySelector('.form-status');
  const botao = form.querySelector('button[type="submit"]');
  botao.disabled = true;
  status.className = 'form-status';
  status.textContent = 'Salvando...';

  // Os dados como o banco espera (Number() transforma o texto do campo em número)
  const dados = {
    nome: form.elements.nome.value.trim(),
    duracao_minutos: Number(form.elements.duracao.value),
    preco: form.elements.preco.value === '' ? null : Number(form.elements.preco.value),
    preco_medio: form.elements.preco_medio.value === '' ? null : Number(form.elements.preco_medio.value),
    preco_grande: form.elements.preco_grande.value === '' ? null : Number(form.elements.preco_grande.value),
    veiculo: form.elements.veiculo.value,
    ordem: servico.ordem, // a posição agora muda pelas setas
    ativo: form.elements.ativo.checked,
  };

  let resposta;
  if (servico.id) {
    // Já existe: atualiza (update)
    resposta = await db.from('servicos').update(dados).eq('id', servico.id);
  } else {
    // Novo: cria (insert) e pega o id que o banco gerou
    resposta = await db
      .from('servicos')
      .insert({ ...dados, estabelecimento_id: estabelecimento.id })
      .select('id')
      .single();
    if (!resposta.error) servico.id = resposta.data.id; // a partir de agora, é update
  }

  botao.disabled = false;

  if (resposta.error) {
    console.error(resposta.error);
    status.className = 'form-status erro';
    status.textContent = 'Erro ao salvar.';
    return;
  }

  Object.assign(servico, dados); // guarda os valores novos no objeto do serviço
  atualizarResumoServico(cartao, servico);
  status.textContent = '✓ Salvo';
}

// Botão "+ Novo serviço": um cartão em branco, já aberto, no fim da lista
document.querySelector('#botao-novo-servico').addEventListener('click', () => {
  const lista = document.querySelector('#lista-editar-servicos');
  const proximaPosicao = lista.children.length + 1;
  const cartao = criarFormServico({ nome: '', duracao_minutos: 30, preco: null, preco_medio: null, preco_grande: null, veiculo: 'carro', ordem: proximaPosicao, ativo: true });
  cartao.open = true;
  lista.appendChild(cartao);
  atualizarPosicoes();
  cartao.querySelector('input[name="nome"]').focus();
});

// ===== HORÁRIOS DE TRABALHO =====

// Índice = número do dia no banco (0 = domingo ... 6 = sábado)
const NOMES_DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

// Dias que já existem no banco (para saber se é update, insert ou delete)
let diasSalvos = [];

async function carregarSemana() {
  const { data: horarios, error } = await db
    .from('horarios_trabalho')
    .select('dia_semana, hora_inicio, ultimo_inicio')
    .eq('estabelecimento_id', estabelecimento.id);

  if (error) {
    console.error(error);
    return;
  }

  diasSalvos = horarios.map((h) => h.dia_semana);

  const lista = document.querySelector('#lista-semana');
  lista.innerHTML = '';

  // Selo do topo: "5 dias abertos"
  document.querySelector('#resumo-semana').textContent =
    `${horarios.length} ${horarios.length === 1 ? 'dia aberto' : 'dias abertos'}`;

  NOMES_DIAS.forEach((nome, numero) => {
    // .find = procura o horário deste dia (undefined se estiver fechado)
    const horario = horarios.find((h) => h.dia_semana === numero);

    const linha = document.createElement('div');
    linha.className = 'dia-semana-linha';
    linha.dataset.dia = numero;
    linha.innerHTML = `
      <label class="interruptor">
        <input type="checkbox" class="dia-aberto">
        <span class="interruptor-trilho"></span>
      </label>
      <span class="dia-nome">${nome}</span>
      <div class="dia-horas">
        <label class="hora"><small>Abre</small><input type="time" class="dia-inicio" step="1800"></label>
        <span class="hora-ate">até</span>
        <label class="hora"><small>Último início</small><input type="time" class="dia-ultimo" step="1800"></label>
      </div>
      <span class="dia-fechado">Fechado</span>`;

    const aberto = linha.querySelector('.dia-aberto');
    const inicio = linha.querySelector('.dia-inicio');
    const ultimo = linha.querySelector('.dia-ultimo');

    // O banco devolve "09:00:00"; o campo de hora quer "09:00" (.slice(0, 5) = 5 primeiros caracteres)
    aberto.checked = Boolean(horario);
    inicio.value = horario ? horario.hora_inicio.slice(0, 5) : '09:00';
    ultimo.value = horario ? horario.ultimo_inicio.slice(0, 5) : '20:00';

    // Dia fechado: a classe "fechado" troca as horas pelo texto "Fechado" (o CSS faz isso)
    const atualizar = () => linha.classList.toggle('fechado', !aberto.checked);
    aberto.addEventListener('change', atualizar);
    atualizar();

    lista.appendChild(linha);
  });
}

document.querySelector('#form-semana').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const status = document.querySelector('#semana-status');
  status.className = 'form-status';
  status.textContent = 'Salvando...';

  // Uma "tarefa" (pedido ao banco) para cada dia que mudou
  const tarefas = [];

  for (const linha of document.querySelectorAll('#lista-semana [data-dia]')) {
    const dia = Number(linha.dataset.dia);
    const aberto = linha.querySelector('.dia-aberto').checked;
    const inicio = linha.querySelector('.dia-inicio').value;
    const ultimo = linha.querySelector('.dia-ultimo').value;
    const jaExiste = diasSalvos.includes(dia);

    if (aberto && inicio > ultimo) {
      status.className = 'form-status erro';
      status.textContent = `${NOMES_DIAS[dia]}: o último início não pode ser antes da abertura.`;
      return;
    }

    const doDia = (consulta) => consulta.eq('estabelecimento_id', estabelecimento.id).eq('dia_semana', dia);

    if (aberto && jaExiste) {
      tarefas.push(doDia(db.from('horarios_trabalho').update({ hora_inicio: inicio, ultimo_inicio: ultimo })));
    } else if (aberto && !jaExiste) {
      tarefas.push(db.from('horarios_trabalho').insert({
        estabelecimento_id: estabelecimento.id, dia_semana: dia, hora_inicio: inicio, ultimo_inicio: ultimo
      }));
    } else if (!aberto && jaExiste) {
      tarefas.push(doDia(db.from('horarios_trabalho').delete()));
    }
  }

  // Promise.all = manda todos os pedidos juntos e espera todos terminarem
  const respostas = await Promise.all(tarefas);
  const falhou = respostas.find((r) => r.error);

  if (falhou) {
    console.error(falhou.error);
    status.className = 'form-status erro';
    status.textContent = 'Erro ao salvar.';
    return;
  }

  status.textContent = '✓ Salvo';
  carregarSemana(); // atualiza a lista "diasSalvos"
});

// ===== FOLGAS =====

async function carregarFolgas() {
  const lista = document.querySelector('#lista-folgas');

  // Só as folgas de hoje em diante (as antigas não interessam mais)
  const { data: folgas, error } = await db
    .from('folgas')
    .select('data, motivo')
    .eq('estabelecimento_id', estabelecimento.id)
    .gte('data', isoDia(new Date()))
    .order('data');

  if (error) {
    console.error(error);
    return;
  }

  if (folgas.length === 0) {
    lista.innerHTML = '<p class="aviso">Nenhuma folga marcada.</p>';
    return;
  }

  lista.innerHTML = '';
  folgas.forEach((folga) => {
    // T12:00 = meio-dia, para o fuso não "voltar" a data um dia
    const data = new Date(`${folga.data}T12:00:00`);

    const item = document.createElement('div');
    item.className = 'folga';
    item.innerHTML = `
      <div class="folga-data">
        <strong>${data.getDate()}</strong>
        <span>${data.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</span>
      </div>
      <div class="folga-info">
        <strong>${data.toLocaleDateString('pt-BR', { weekday: 'long' })}</strong>
        <span class="folga-motivo"></span>
      </div>
      <button class="botao-icone" aria-label="Remover folga" title="Remover folga">${ICONE_LIXEIRA}</button>`;

    // O motivo foi digitado por alguém: entra com textContent (seguro)
    item.querySelector('.folga-motivo').textContent = folga.motivo || 'Sem motivo';
    item.querySelector('button').addEventListener('click', () => removerFolga(folga.data));

    lista.appendChild(item);
  });
}

async function removerFolga(data) {
  if (!confirm('Remover esta folga? O dia volta a aceitar agendamentos.')) return;

  const { error } = await db
    .from('folgas')
    .delete()
    .eq('estabelecimento_id', estabelecimento.id)
    .eq('data', data);

  if (error) {
    console.error(error);
    alert('Não foi possível remover.');
    return;
  }
  carregarFolgas();
}

iniciar();

// ===== OLHINHO DA PREVISÃO DO DIA =====
// Esconde o valor em R$ (ex.: cliente olhando a tela do celular).
// A escolha fica salva neste aparelho (localStorage), igual ao modo escuro.
let valorDoDia = '–';
let valorOculto = localStorage.getItem('ocultarValor') === 'sim';

function mostrarValorDoDia() {
  document.querySelector('#kpi-valor').textContent = valorOculto ? 'R$ ••••' : valorDoDia;

  const botao = document.querySelector('#botao-olho-valor');
  botao.classList.toggle('oculto', valorOculto); // o CSS troca o olho aberto pelo riscado
  botao.setAttribute('aria-label', valorOculto ? 'Mostrar valor' : 'Esconder valor');
  botao.title = botao.getAttribute('aria-label');
}

document.querySelector('#botao-olho-valor').addEventListener('click', () => {
  valorOculto = !valorOculto; // ! = inverte: true vira false e vice-versa
  localStorage.setItem('ocultarValor', valorOculto ? 'sim' : 'nao');
  mostrarValorDoDia();
});

mostrarValorDoDia();


// ===== AVISO AO VIVO DE AGENDAMENTO NOVO =====
// Supabase Realtime: o banco "avisa" o painel aberto quando entra um agendamento.
// Analogia: em vez de o painel perguntar "chegou algo?" toda hora,
// o banco liga para ele quando chega. As regras de RLS valem aqui também.
let canalAvisos = null;

function ouvirAgendamentosNovos() {
  if (canalAvisos) return; // já está ouvindo: não abre um segundo "telefone"

  canalAvisos = db
    .channel('agendamentos-novos')
    .on(
      'postgres_changes',
      {
        event: 'INSERT', // só agendamentos NOVOS
        schema: 'public',
        table: 'agendamentos',
        filter: `estabelecimento_id=eq.${estabelecimento.id}`
      },
      (mudanca) => avisarNovoAgendamento(mudanca.new) // mudanca.new = a linha que entrou
    )
    .subscribe();
}

function pararDeOuvir() {
  if (canalAvisos) db.removeChannel(canalAvisos);
  canalAvisos = null;
}

function avisarNovoAgendamento(ag) {
  const dia = new Date(ag.inicio).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
  const texto = `${ag.nome_cliente} · ${dia} às ${formatarHora(ag.inicio)}`;

  tocarSom();
  mostrarToast(`🚗 Novo agendamento: ${texto}`, new Date(ag.inicio));

  // Notificação do sistema: aparece mesmo com outra aba ou app na frente
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('Novo agendamento!', { body: texto, icon: 'img/logo.webp' });
  }

  carregarAgenda();  // atualiza a lista e os números sem recarregar a página
  carregarSemana();
}

// Aviso flutuante. Clicou: abre a agenda no dia do agendamento.
let toastTimer = null;
let toastDia = null;

function mostrarToast(texto, dia) {
  const toast = document.querySelector('#toast');
  toast.textContent = texto; // textContent: o nome do cliente nunca vira código
  toast.classList.remove('escondido');
  toastDia = dia;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('escondido'), 10000); // some em 10 s
}

document.querySelector('#toast').addEventListener('click', () => {
  document.querySelector('#toast').classList.add('escondido');
  if (toastDia) {
    diaAgenda = toastDia;
    carregarAgenda();
  }
});

// Som de "plim-plim" feito pelo próprio navegador (sem arquivo de áudio).
// O navegador só deixa tocar som depois que a pessoa clicou na página uma vez.
let audio = null;
document.addEventListener('click', () => {
  if (!audio) audio = new AudioContext();
});

function tocarSom() {
  if (!audio) return;
  audio.resume();
  [880, 1175].forEach((frequencia, i) => {
    const nota = audio.createOscillator();
    const volume = audio.createGain();
    nota.frequency.value = frequencia;
    volume.gain.value = 0.15;
    nota.connect(volume).connect(audio.destination);
    const inicio = audio.currentTime + i * 0.18;
    nota.start(inicio);
    nota.stop(inicio + 0.15);
  });
}

// Celular bloqueado ou aba em segundo plano podem perder avisos.
// Quando a pessoa volta para o painel, recarrega a agenda para não ficar nada para trás.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && estabelecimento) {
    carregarAgenda();
  }
});

// Botão "Ativar notificações" no menu do perfil
function atualizarBotaoAvisos() {
  const texto = document.querySelector('#avisos-texto');
  if (!('Notification' in window)) {
    texto.textContent = 'Notificações indisponíveis';
    return;
  }
  const textos = {
    granted: 'Notificações ativadas ✓',
    denied: 'Notificações bloqueadas',
    default: 'Ativar notificações'
  };
  texto.textContent = textos[Notification.permission];
}

document.querySelector('#botao-avisos').addEventListener('click', async () => {
  if (!('Notification' in window)) {
    alert('Este navegador não mostra notificações. O aviso com som continua funcionando com o painel aberto.');
    return;
  }
  if (Notification.permission === 'denied') {
    alert('As notificações foram bloqueadas. Libere no cadeado ao lado do endereço do site.');
    return;
  }
  await Notification.requestPermission(); // abre a pergunta "Permitir notificações?"
  atualizarBotaoAvisos();
});

atualizarBotaoAvisos();
