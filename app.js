// Conexão com o Supabase
const SUPABASE_URL = 'https://lkltwzsufhljyckrhqca.supabase.co';
const SUPABASE_KEY = 'sb_publishable_ad8KPNtgy97W0xQawAlT1g_CYXHpVcY';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Escolhas do cliente
let estabelecimento = null;
let servicoEscolhido = null;
let horarioEscolhido = null;
let diaEscolhido = null;
let porteEscolhido = null; // 'pequeno', 'medio', 'grande' ou 'moto'
let todosServicos = [];    // carregados uma vez; a lista na tela é filtrada pelo veículo

// Nome bonito de cada porte (para o resumo e a mensagem do WhatsApp)
const NOMES_PORTE = {
  pequeno: 'Carro pequeno',
  medio: 'Carro médio',
  grande: 'Carro grande',
  moto: 'Moto'
};

// Lava-jato do endereço (?b=mirellas)
const slug = new URLSearchParams(window.location.search).get('b');

// Mostra uma tela e esconde as outras
function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((tela) => tela.classList.remove('ativa'));
  document.querySelector(`#${id}`).classList.add('ativa');
  window.scrollTo(0, 0);
}

// Botões "Voltar": cada um sabe pra qual tela volta
document.querySelectorAll('[data-voltar]').forEach((botao) => {
  botao.addEventListener('click', () => mostrarTela(botao.dataset.voltar));
});

// Botões de avançar
document.querySelector('#botao-comecar').addEventListener('click', () => mostrarTela('tela-veiculo'));
document.querySelector('#proximo-veiculo').addEventListener('click', () => {
  mostrarServicos(); // monta a lista de novo, com os preços do porte escolhido
  mostrarTela('tela-servico');
});

// Cartões de veículo: igual aos serviços, só um fica selecionado
document.querySelectorAll('.veiculo').forEach((botao) => {
  botao.addEventListener('click', () => {
    document.querySelectorAll('.veiculo').forEach((b) => b.classList.remove('selecionado'));
    botao.classList.add('selecionado');
    porteEscolhido = botao.dataset.porte; // lê o data-porte do HTML
    document.querySelector('#proximo-veiculo').disabled = false;
  });
});
document.querySelector('#proximo-servico').addEventListener('click', () => mostrarTela('tela-data'));
document.querySelector('#proximo-data').addEventListener('click', () => {
  mostrarTela('tela-horario');
  carregarHorarios(diaEscolhido); // calcula os horários do dia escolhido
});
document.querySelector('#proximo-horario').addEventListener('click', () => {
  preencherResumo();
  mostrarTela('tela-dados');
});

// "Voltar para o início": recarrega a página e limpa todas as escolhas
document.querySelector('#botao-reiniciar').addEventListener('click', () => window.location.reload());

// 60 -> "1 hora", 90 -> "1h 30min", 15 -> "15 min"
function formatarDuracao(minutos) {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} min`;
  if (resto === 0) return horas === 1 ? '1 hora' : `${horas} horas`;
  return `${horas}h ${resto}min`;
}

// Preço do serviço para o porte escolhido.
// "preco" = pequeno (e moto). Médio/grande vazios? Usa o "preco" mesmo.
function precoDoPorte(servico) {
  if (porteEscolhido === 'medio' && servico.preco_medio !== null) return servico.preco_medio;
  if (porteEscolhido === 'grande' && servico.preco_grande !== null) return servico.preco_grande;
  return servico.preco;
}

// Serviço com preço por porte mostra o valor exato.
// Sem preço por porte (ex.: estofados), o valor é o mínimo: "a partir de".
function temPrecoPorPorte(servico) {
  return servico.preco_medio !== null || servico.preco_grande !== null;
}

// Preço em Real ou "a consultar"
function formatarPreco(servico) {
  const preco = precoDoPorte(servico);
  if (preco === null) return 'a consultar';
  const valor = Number(preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return temPrecoPorPorte(servico) ? valor : `a partir de ${valor}`;
}

// Dia + hora no fuso de Brasília
function paraData(dia, hora) {
  return new Date(`${dia}T${hora.slice(0, 5)}:00-03:00`);
}

// Data -> "14:00"
function formatarHora(data) {
  return data.toLocaleTimeString('pt-BR', {
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'
  });
}

// Data -> "2026-12-04" (formato que o banco usa)
function isoDia(data) {
  return data.toLocaleDateString('sv-SE');
}

// Até quantos dias à frente o cliente pode agendar (faixa mostra 14, calendário até este limite)
const DIAS_A_FRENTE = 60;

// Preenchidos uma vez, em carregarDiasAbertos()
let diasDeTrabalho = []; // ex.: [2, 3, 4, 5, 6] (terça a sábado)
let datasDeFolga = [];   // ex.: ['2026-12-25']

// Busca no banco os dias de trabalho e as folgas do período
async function carregarDiasAbertos() {
  const { data: expedientes } = await db
    .from('horarios_trabalho')
    .select('dia_semana')
    .eq('estabelecimento_id', estabelecimento.id);
  diasDeTrabalho = expedientes.map((e) => e.dia_semana);

  const hoje = new Date();
  const limite = new Date();
  limite.setDate(hoje.getDate() + DIAS_A_FRENTE);

  const { data: folgas } = await db
    .from('folgas')
    .select('data')
    .eq('estabelecimento_id', estabelecimento.id)
    .gte('data', isoDia(hoje))
    .lte('data', isoDia(limite));
  datasDeFolga = folgas.map((f) => f.data);
}

// O lava-jato atende nesse dia? (usada pela faixa E pelo calendário)
function diaAberto(data) {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);          // meia-noite de hoje
  const limite = new Date(hoje);
  limite.setDate(hoje.getDate() + DIAS_A_FRENTE);

  return data >= hoje
    && data <= limite
    && diasDeTrabalho.includes(data.getDay())
    && !datasDeFolga.includes(isoDia(data));
}

// O que acontece ao escolher um dia (na faixa OU no calendário)
function escolherDia(data) {
  diaEscolhido = isoDia(data);

  // Ex.: "sexta-feira, 4 de dezembro"
  document.querySelector('#dia-escolhido').textContent =
    data.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  document.querySelector('#proximo-data').disabled = false;

  // Destaca o dia na faixa (se ele estiver entre os 14) e rola até ele
  document.querySelectorAll('.dia').forEach((b) => b.classList.remove('selecionado'));
  const naFaixa = document.querySelector(`.dia[data-dia="${diaEscolhido}"]`);
  if (naFaixa) {
    naFaixa.classList.add('selecionado');
    naFaixa.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  // Mostra no calendário o mês do dia escolhido, já destacado
  mesDoCalendario = new Date(data.getFullYear(), data.getMonth(), 1);
  desenharCalendario();
}

// Cria a faixa com os próximos 14 dias
function mostrarDias() {
  const lista = document.querySelector('#lista-dias');
  const hoje = new Date();

  for (let i = 0; i < 14; i++) {
    const data = new Date();
    data.setDate(hoje.getDate() + i);

    const semana = data.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const mes = data.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    const numero = String(data.getDate()).padStart(2, '0');

    const botao = document.createElement('button');
    botao.className = 'dia';
    botao.dataset.dia = isoDia(data); // etiqueta para o calendário achar este botão
    botao.innerHTML = `
      <span class="dia-semana">${i === 0 ? 'Hoje' : semana}</span>
      <span class="dia-numero">${numero}</span>
      <span class="dia-mes">${mes}</span>
    `;

    botao.disabled = !diaAberto(data);
    botao.addEventListener('click', () => escolherDia(data));

    lista.appendChild(botao);
  }
}

// ===== Calendário do mês (sempre aberto) =====
let mesDoCalendario = new Date(new Date().getFullYear(), new Date().getMonth(), 1); // dia 1 do mês que aparece

function desenharCalendario() {
  const grade = document.querySelector('#calendario-grade');
  grade.innerHTML = '';

  const ano = mesDoCalendario.getFullYear();
  const mes = mesDoCalendario.getMonth(); // 0 = janeiro ... 11 = dezembro

  // Ex.: "dezembro de 2026"
  document.querySelector('#calendario-titulo').textContent =
    new Date(ano, mes, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  // Espaços vazios antes do dia 1 (se o mês começa numa quarta, pula dom, seg e ter)
  const diaDaSemanaDoDia1 = new Date(ano, mes, 1).getDay();
  for (let i = 0; i < diaDaSemanaDoDia1; i++) {
    grade.appendChild(document.createElement('span'));
  }

  // Dia 0 do mês seguinte = último dia deste mês (truque clássico)
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();

  for (let dia = 1; dia <= diasNoMes; dia++) {
    const data = new Date(ano, mes, dia);
    const botao = document.createElement('button');
    botao.className = 'cal-dia';
    botao.textContent = dia;
    botao.disabled = !diaAberto(data);

    if (isoDia(data) === diaEscolhido) botao.classList.add('selecionado');

    botao.addEventListener('click', () => escolherDia(data));

    grade.appendChild(botao);
  }

  // Setas: não volta antes do mês atual nem passa do limite
  const hoje = new Date();
  const limite = new Date();
  limite.setDate(hoje.getDate() + DIAS_A_FRENTE);
  document.querySelector('#mes-anterior').disabled =
    ano === hoje.getFullYear() && mes === hoje.getMonth();
  document.querySelector('#mes-seguinte').disabled =
    ano === limite.getFullYear() && mes === limite.getMonth();
}

// Setas do calendário
document.querySelector('#mes-anterior').addEventListener('click', () => {
  mesDoCalendario.setMonth(mesDoCalendario.getMonth() - 1);
  desenharCalendario();
});

document.querySelector('#mes-seguinte').addEventListener('click', () => {
  mesDoCalendario.setMonth(mesDoCalendario.getMonth() + 1);
  desenharCalendario();
});

// Busca o lava-jato e os serviços
async function carregar() {
  const { data, error } = await db
    .from('estabelecimentos')
    .select('id, nome, whatsapp, intervalo_minutos, cor')
    .eq('slug', slug)
    .single();

  if (error) {
    console.error('Erro ao buscar o lava-jato:', error);
    document.querySelector('#titulo').textContent = 'Lava-jato não encontrado';
    return;
  }

  estabelecimento = data;
  document.documentElement.dataset.cor = estabelecimento.cor || 'vermelho'; // cor escolhida no painel
  document.querySelector('#titulo').textContent = estabelecimento.nome;
  document.querySelector('#botao-comecar').disabled = false; // libera o "Agendar agora"

  const { data: servicos } = await db
    .from('servicos')
    .select('id, nome, duracao_minutos, preco, preco_medio, preco_grande, veiculo')
    .eq('estabelecimento_id', estabelecimento.id)
    .order('ordem'); // posição definida no painel (coluna ordem)

  todosServicos = servicos; // a lista aparece depois que o cliente escolhe o veículo

  await carregarDiasAbertos();
  mostrarDias();
  desenharCalendario();
  selecionarPrimeiroDiaAberto();
}

// Já deixa escolhido o dia de hoje (ou o próximo dia aberto, se hoje estiver fechado)
function selecionarPrimeiroDiaAberto() {
  for (let i = 0; i <= DIAS_A_FRENTE; i++) {
    const data = new Date();
    data.setDate(data.getDate() + i);
    if (diaAberto(data)) {
      escolherDia(data);
      return; // achou: para o loop e sai da função
    }
  }
}

// Um cartão por serviço (só os do tipo de veículo escolhido)
function mostrarServicos() {
  const lista = document.querySelector('#lista-servicos');
  lista.innerHTML = '';                                       // limpa a lista anterior
  servicoEscolhido = null;                                    // trocou o veículo: escolhe o serviço de novo
  document.querySelector('#proximo-servico').disabled = true;

  // Moto vê só serviços de moto; carro vê só serviços de carro
  const tipo = porteEscolhido === 'moto' ? 'moto' : 'carro';
  const servicos = todosServicos.filter((s) => s.veiculo === tipo);

  if (servicos.length === 0) {
    lista.innerHTML = '<p class="aviso">Nenhum serviço disponível para este veículo.</p>';
    return;
  }

  servicos.forEach((servico) => {
    const botao = document.createElement('button');
    botao.className = 'servico';
    botao.innerHTML = `
      <span class="servico-icone">${servico.veiculo === 'moto' ? '🏍️' : '🚗'}</span>
      <span class="servico-texto">
        <span class="servico-nome">${servico.nome}</span>
        <span class="servico-detalhe">${formatarDuracao(servico.duracao_minutos)}</span>
        <span class="servico-preco">${formatarPreco(servico)}</span>
      </span>
    `;

    botao.addEventListener('click', () => {
      // Destaca só o serviço clicado
      document.querySelectorAll('#lista-servicos .servico').forEach((b) => b.classList.remove('selecionado'));
      botao.classList.add('selecionado');
      servicoEscolhido = servico;
      document.querySelector('#proximo-servico').disabled = false; // libera o "Próximo"
    });

    lista.appendChild(botao);
  });
}

// Calcula e mostra os horários livres do dia
async function carregarHorarios(dia) {
  const lista = document.querySelector('#lista-horarios');
  const aviso = document.querySelector('#sem-horarios');

  // Limpa a tela e trava o "Próximo" até escolher um horário
  lista.innerHTML = '<p class="aviso">Carregando horários...</p>';
  aviso.classList.add('escondido');
  horarioEscolhido = null;
  document.querySelector('#proximo-horario').disabled = true;

  // Subtítulo: "sexta-feira, 4 de dezembro"
  document.querySelector('#horario-dia').textContent =
    new Date(`${dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  const diaSemana = new Date(`${dia}T12:00:00`).getDay();

  const { data: expedientes } = await db
    .from('horarios_trabalho')
    .select('hora_inicio, ultimo_inicio')
    .eq('estabelecimento_id', estabelecimento.id)
    .eq('dia_semana', diaSemana);

  const { data: folgas } = await db
    .from('folgas')
    .select('id')
    .eq('estabelecimento_id', estabelecimento.id)
    .eq('data', dia);

  const { data: ocupados } = await db.rpc('horarios_ocupados', {
    p_estabelecimento_id: estabelecimento.id,
    p_data: dia
  });

  const passo = estabelecimento.intervalo_minutos * 60000;
  const duracao = servicoEscolhido.duracao_minutos * 60000;
  const livres = [];

  if (folgas.length === 0) {
    expedientes.forEach((exp) => {
      let inicio = paraData(dia, exp.hora_inicio);
      const ultimoInicio = paraData(dia, exp.ultimo_inicio);

      while (inicio.getTime() <= ultimoInicio.getTime()) {
        const fim = new Date(inicio.getTime() + duracao);

        const bateComAlguem = ocupados.some((o) =>
          inicio < new Date(o.fim) && fim > new Date(o.inicio)
        );

        if (!bateComAlguem && inicio > new Date()) {
          livres.push(inicio);
        }

        inicio = new Date(inicio.getTime() + passo);
      }
    });
  }

  livres.sort((a, b) => a - b);
  lista.innerHTML = ''; // tira o "Carregando..."

  if (livres.length === 0) {
    aviso.classList.remove('escondido');
    return;
  }

  livres.forEach((horario) => {
    const botao = document.createElement('button');
    botao.className = 'horario';
    const fim = new Date(horario.getTime() + duracao);
    botao.textContent = formatarHora(horario); // ex.: "11:00" (o horário de término aparece no resumo)

    botao.addEventListener('click', () => {
      document.querySelectorAll('.horario').forEach((b) => b.classList.remove('selecionado'));
      botao.classList.add('selecionado');
      horarioEscolhido = horario;
      document.querySelector('#proximo-horario').disabled = false; // libera o "Próximo"
    });

    lista.appendChild(botao);
  });
}

// Preenche o "Resumo do agendamento" na tela de dados
function preencherResumo() {
  const fim = new Date(horarioEscolhido.getTime() + servicoEscolhido.duracao_minutos * 60000);

  // Ex.: "Sexta-feira, 04/12/2026"
  const data = horarioEscolhido.toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo'
  });

  document.querySelector('#resumo-servico').textContent = servicoEscolhido.nome;
  // Ex.: "Carro médio · 1 hora · R$ 90,00"
  document.querySelector('#resumo-duracao').textContent =
    `${NOMES_PORTE[porteEscolhido]} · ${formatarDuracao(servicoEscolhido.duracao_minutos)} · ${formatarPreco(servicoEscolhido)}`;
  document.querySelector('#resumo-data').textContent = data.charAt(0).toUpperCase() + data.slice(1);
  document.querySelector('#resumo-hora').textContent = `${formatarHora(horarioEscolhido)} – ${formatarHora(fim)}`;
  document.querySelector('#mensagem-erro').classList.add('escondido');
}

// Envio do formulário
document.querySelector('#formulario').addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const botao = document.querySelector('#botao-confirmar');
  const erro = document.querySelector('#mensagem-erro');
  const nome = document.querySelector('#campo-nome').value.trim();
  const telefone = document.querySelector('#campo-telefone').value.replace(/\D/g, '');

  erro.classList.add('escondido');
  botao.disabled = true;
  botao.textContent = 'Enviando...';

  const { error } = await db.rpc('criar_agendamento', {
    p_servico_id: servicoEscolhido.id,
    p_inicio: horarioEscolhido.toISOString(),
    p_nome: nome,
    p_telefone: telefone,
    p_porte: porteEscolhido
  });

  botao.disabled = false;
  botao.textContent = '✓ Confirmar agendamento';

  if (error) {
    erro.textContent = error.message;
    erro.classList.remove('escondido');
    return;
  }

  mostrarConfirmacao(nome);
});

// Tela final + botão opcional do WhatsApp
function mostrarConfirmacao(nome) {
  const dia = horarioEscolhido.toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo'
  });
  const hora = formatarHora(horarioEscolhido);

  // Ex.: "Lavagem completa · sexta-feira, 04/12 às 11:00"
  document.querySelector('#resumo-final').textContent = `${servicoEscolhido.nome} · ${dia} às ${hora}`;

  // Mensagem pronta para o lava-jato
  const mensagem = `Olá! Acabei de agendar pelo site:\n${servicoEscolhido.nome} (${formatarPreco(servicoEscolhido)})\nVeículo: ${NOMES_PORTE[porteEscolhido]}\n${dia} às ${hora}\nNome: ${nome}`;
  const link = `https://wa.me/${estabelecimento.whatsapp}?text=${encodeURIComponent(mensagem)}`;
  document.querySelector('#botao-whatsapp').href = link;

  mostrarTela('tela-sucesso');
  // Sem aviso automático por enquanto: o lava-jato fica sabendo quando o
  // cliente toca em "Avisar no WhatsApp" (ou olhando o painel).
  iniciarContador(link);
}

// ===== Redirecionamento automático para o WhatsApp =====
// Se o cliente não tocar no botão, abrimos o WhatsApp sozinhos depois de alguns segundos.
const SEGUNDOS_PARA_ABRIR = 3;
let contador = null; // guarda o setInterval para podermos parar

function iniciarContador(link) {
  let restante = SEGUNDOS_PARA_ABRIR;
  const texto = document.querySelector('#contador-segundos');
  texto.textContent = restante;
  document.querySelector('#contador-whatsapp').classList.remove('escondido');

  contador = setInterval(() => {
    restante--;
    texto.textContent = restante;
    if (restante <= 0) {
      pararContador();
      // Mesma aba: o navegador bloquearia uma aba nova aberta sem toque do cliente.
      window.location.href = link;
    }
  }, 1000);
}

function pararContador() {
  clearInterval(contador);
  document.querySelector('#contador-whatsapp').classList.add('escondido');
}

// Tocou no botão ou em "Cancelar": não precisa mais do redirecionamento
document.querySelector('#botao-whatsapp').addEventListener('click', pararContador);
document.querySelector('#contador-cancelar').addEventListener('click', pararContador);

// Começa aqui
carregar();