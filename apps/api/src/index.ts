import { env } from './config/env';
import { buildApp } from './app';
import { ensureDefaultAgents } from './services/ai.service';
import { startHubHeartbeat } from './services/telemetry.service';
import { ensureAssumptions } from './services/cost.service';

async function main() {
  const app = await buildApp();
  await ensureDefaultAgents();
  await ensureAssumptions();
  startHubHeartbeat();
  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });
  console.log(`PilotoHub API [${env.APP_ENV}] em http://localhost:${env.API_PORT}`);
}

main().catch((e) => {
  console.error('❌ Falha ao iniciar a API:', e);
  process.exit(1);
});
