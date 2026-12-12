// Produção (deploy pelo painel SynteraHub): sobe a API (API_PORT, padrão 3251) e a web na PORT do hub.
// As variáveis vêm do ambiente (o PM2 carrega o .env.prd) — não depende de dotenv.
import { spawn } from 'node:child_process';

const port = process.env.PORT;
if (!port) {
  console.error('PORT não definida.');
  process.exit(1);
}

const procs = [
  spawn('npm', ['run', 'start', '-w', 'apps/api'], { stdio: 'inherit', env: process.env }),
  spawn('npx', ['next', 'start', '-p', port], { cwd: 'apps/web', stdio: 'inherit', env: process.env }),
];

let exiting = false;
const stop = (code) => {
  if (exiting) return;
  exiting = true;
  for (const p of procs) p.kill('SIGTERM');
  setTimeout(() => process.exit(code), 2000).unref();
};
for (const p of procs) p.on('exit', (code) => stop(code ?? 1)); // se um cai, derruba o outro: o PM2 reinicia o conjunto
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));
