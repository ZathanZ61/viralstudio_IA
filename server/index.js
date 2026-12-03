// Ponto de entrada: node server/index.js
import { loadDotEnvFile, assertSafeToListen } from './lib/config.js';
loadDotEnvFile();

const { createApp } = await import('./app.js');

let app;
try {
  app = createApp();
  assertSafeToListen(app.cfg);
} catch (e) {
  console.error(`\n  ERRO: ${e.message}\n`);
  process.exit(1);
}

const { server, cfg, ffmpeg } = app;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  A porta ${cfg.port} já está em uso. Feche a outra janela do ViralStudio ou mude PORT no arquivo .env.\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(cfg.port, cfg.host, () => {
  const f = ffmpeg.info();
  const shown = cfg.host === '0.0.0.0' ? 'localhost' : cfg.host;
  console.log('\n  ViralStudio AI');
  console.log(`  Abra no navegador: http://${shown}:${cfg.port}`);
  console.log(`  Dados em: ${cfg.dataDir}`);
  console.log(`  FFmpeg: ${f.available ? `OK (${f.version})` : 'NÃO ENCONTRADO — exportar vídeo não vai funcionar'}`);
  f.issues.forEach((i) => console.log(`    ! ${i}`));
  console.log(`  IA: ${app.ai.isConfigured() ? 'configurada' : 'nenhuma (modo local)'}`);
  if (cfg.appPassword) console.log('  Acesso protegido por senha.');
  console.log('\n  Para encerrar, feche esta janela ou pressione Ctrl+C.\n');
});

const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
