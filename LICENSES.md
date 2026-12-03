# Licenças e créditos

## ViralStudio AI
Código deste projeto: licença **MIT** (veja `package.json`). Texto da licença MIT padrão; copyright dos autores do ViralStudio AI.

## Dependências
- **Node.js** (runtime, MIT) — o app usa apenas módulos nativos; **não há pacotes npm** de terceiros.
- **FFmpeg** — dependência **externa**, não distribuída neste repositório. Instalada separadamente pelo usuário (ou pelo `Dockerfile`, via pacote do Debian). Dependendo da compilação, é LGPL ou GPL; como é executado como programa separado, o código do ViralStudio AI não é afetado. Quem redistribuir binários do FFmpeg deve cumprir a licença deles: https://ffmpeg.org/legal.html
- **Poppins** (fontes em `public/fonts/`) — SIL Open Font License 1.1, © Indian Type Foundry. Uso comercial e redistribuição permitidos.

## Projetos avaliados (referência)
Foram avaliados como inspiração, **sem copiar código**: HyperFrames (heygen-com), reframe-oss, frontstage (x777), givemotion e OpenChatCut. Nenhum deles faz parte deste repositório. Se algum for integrado no futuro, confira antes a licença atual no repositório de origem e acrescente aqui.

## Serviços opcionais
Gemini (Google), Claude (Anthropic), OpenAI, Ollama e Google Trends são serviços de terceiros, usados só se você configurar. Siga os termos de cada um.
