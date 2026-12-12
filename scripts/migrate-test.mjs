// Aplica as migrations no banco de TESTE (pilotohub_test), sem precisar de um 4o arquivo .env.
import { spawnSync } from 'node:child_process';

const url = 'postgresql://postgres:123456@localhost:5432/pilotohub_test?schema=public';
const r = spawnSync('npx', ['prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, DATABASE_URL: url },
});
process.exit(r.status ?? 1);
