// ===== MODO CLARO / ESCURO (usado pelo site do cliente E pelo painel) =====
// Este arquivo é carregado no <head> SEM "defer": assim o tema é aplicado
// antes da página aparecer e ela não "pisca" branca no modo escuro.

// 1) Aplica o tema já: o que a pessoa escolheu antes, ou o do sistema do aparelho
try {
  const salvo = localStorage.getItem('tema'); // 'claro', 'escuro' ou null
  const sistemaEscuro = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.tema = salvo || (sistemaEscuro ? 'escuro' : 'claro');
} catch (e) {
  document.documentElement.dataset.tema = 'claro'; // aba anônima pode bloquear o localStorage
}

// 2) Quando a página terminar de montar, liga o(s) botão(ões) de tema
document.addEventListener('DOMContentLoaded', () => {
  const botoes = document.querySelectorAll('.botao-tema');

  function atualizarTextos() {
    const escuro = document.documentElement.dataset.tema === 'escuro';
    document.querySelectorAll('.tema-texto').forEach((el) => {
      el.textContent = escuro ? 'Modo claro' : 'Modo escuro';
    });
  }

  botoes.forEach((botao) => {
    botao.addEventListener('click', () => {
      const novo = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
      document.documentElement.dataset.tema = novo;
      atualizarTextos();

      try {
        localStorage.setItem('tema', novo); // lembra a escolha neste navegador
      } catch (e) {}
    });
  });

  atualizarTextos();
});
