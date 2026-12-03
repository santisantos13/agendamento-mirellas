# Agendamento Mirella's Detail's

Site de agendamento online para o lava-jato **Mirella's Detail's**.
Projeto irmão do sistema da Brahiers Barbearia (cópia separada: banco, repositório e site próprios).

O cliente escolhe o serviço, o dia e o horário livre, informa nome e telefone, e o horário fica bloqueado.
O lava-jato é avisado automaticamente pelo Telegram e gerencia tudo no painel (`/painel.html`).

## Tecnologias

- HTML, CSS e JavaScript puro (mobile first)
- [Supabase](https://supabase.com): banco de dados (PostgreSQL), login e regras de acesso (RLS)
- [Netlify](https://www.netlify.com): hospedagem

## Como abrir

Abra o `index.html` com o Live Server do VS Code e acrescente o slug na URL:

```
http://127.0.0.1:5500/index.html?b=mirellas
```
