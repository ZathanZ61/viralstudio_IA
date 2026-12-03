# ViralStudio AI

Estúdio de vídeos comerciais para redes sociais, em português. Você importa fotos, vídeos e músicas, monta o vídeo numa linha do tempo (cortes, textos, legendas, música, filtros e transições) e exporta pronto para **Reels, TikTok, Shorts, Facebook e WhatsApp**. Nove agentes ajudam com tendências, público, estratégia, roteiro, direção criativa, edição, SEO e revisão.

**Funciona sem nenhuma conta de IA.** Edição e exportação são locais. A IA é opcional e melhora textos e roteiros.

## Como usar no Windows 11

1. Instale o **Node.js** (versão 20 ou mais nova): `winget install OpenJS.NodeJS.LTS`
2. Instale o **FFmpeg** (necessário para exportar): `winget install Gyan.FFmpeg`
3. Dê dois cliques em **`INICIAR.bat`**. O navegador abre em http://localhost:3000.
4. Clique em **Novo vídeo**. Para testar, use "Carregar exemplos" na Biblioteca.

Não há `npm install`: o projeto não usa dependências externas. Roda bem com 8 GB de RAM; a exportação faz um vídeo por vez.

Em outros sistemas: `node server/index.js`.

## Configurar a IA (opcional)

Abra **Configurações** no app, ative um provedor e cole a chave. As chaves ficam criptografadas em `data/` e nunca voltam para a tela. Provedores: Gemini, Claude, OpenAI, Ollama (local, gratuito) e qualquer serviço compatível com a API da OpenAI. A ordem da lista é a ordem de **fallback automático**: se um falha, o próximo assume. Também dá para usar variáveis no `.env` (veja `.env.example`). **Nunca coloque chaves no código nem no GitHub.**

## Publicar na web

Fora do seu computador, **defina `APP_PASSWORD`** (o servidor se recusa a abrir sem senha).

- Docker: `APP_PASSWORD=sua-senha docker compose up -d --build`
- Render: use `render.yaml` (precisa de disco persistente) e defina `APP_PASSWORD` no painel.
- Defina `ALLOWED_HOSTS` com o seu domínio. Coloque HTTPS na frente (proxy do provedor ou Caddy/Nginx).

## Testes

`npm test` roda 26 testes (unidade e integração com servidor real, upload, campanha, exportação e segurança). A exportação exige FFmpeg.

## Seus dados

Tudo fica na pasta `data/` (projetos, mídias, exportações, chaves criptografadas). Ela é ignorada pelo Git. Faça backup copiando essa pasta, ou baixe o backup de cada projeto no editor.

## Limites conhecidos

- Tendências ao vivo usam o Google Trends (RSS) e precisam de internet; o calendário comercial brasileiro funciona offline.
- A prévia aproxima as cores dos filtros; o vídeo exportado usa o filtro real.
- Fotos HEIC do iPhone precisam ser convertidas para JPG.
- Opcional: `N8N_WEBHOOK_URL` avisa um fluxo do n8n quando uma exportação termina.

Mais detalhes técnicos em `docs/`. Licenças e créditos: `LICENSES.md`.
