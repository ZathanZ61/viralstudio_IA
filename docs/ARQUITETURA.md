# Arquitetura

- **Servidor** (`server/`): Node.js sem dependências. `app.js` (rotas e segurança), `lib/` (config, cofre de chaves AES-256-GCM, armazenamento em JSON, FFmpeg, render, QA, templates, tendências) e `ai/` (provedores, gerenciador com fallback e disjuntor, 9 agentes, chat).
- **Compartilhado** (`shared/`): modelo da linha do tempo, quebra de texto e legendas. É usado pela prévia no navegador e pela exportação, para que o resultado seja igual.
- **Interface** (`public/`): JavaScript puro em módulos ES, sem etapa de build. Editor em `public/js/editor/`.
- **Exportação**: a linha do tempo vira um grafo `filter_complex` do FFmpeg (xfade, zoompan, drawtext, amix). Um render por vez, escrito em `.part` e renomeado ao final.
- **Dados**: pasta `data/` (ignorada pelo Git).
- **Agentes**: sempre têm modo local determinístico; a IA só enriquece o resultado. Cada resultado traz `verificacao` e `modo`.

## Para continuar
Ideias futuras: Supabase para multiusuário, mais transições, importação de HEIC, teste visual automatizado (`test:ui`).
