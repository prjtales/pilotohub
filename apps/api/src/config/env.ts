import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  APP_ENV: z.enum(['dev', 'hml', 'prd'], { error: '[FATAL] APP_ENV inválido ou ausente (dev | hml | prd).' }),
  DATABASE_URL: z.string().min(1, '[FATAL] DATABASE_URL ausente.'),
  JWT_SECRET: z.string().min(32, '[FATAL] JWT_SECRET precisa de ao menos 32 caracteres.'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  API_PORT: z.coerce.number().default(3251),
  WEB_ORIGIN: z.string().default('http://localhost:3250'),
  ENCRYPTION_KEY: z.string().min(16, '[FATAL] ENCRYPTION_KEY ausente ou curta.'),
  ALLOW_LOCAL_SIGNUP: bool,
  TRIAL_DAYS: z.coerce.number().default(15),
  HUB_API_URL: z.string().optional().default(''),
  HUB_API_KEY: z.string().optional().default(''),
  HUB_API_KEY_PREVIOUS: z.string().optional().default(''),
  HUB_PORTAL_URL: z.string().optional().default(''),
  // SSO: o titular da conta (OWNER) entra pelo IdP OIDC do Hub (Authorization Code + PKCE)
  HUB_OIDC_ISSUER: z.string().optional().default('').transform((v) => v.replace(/\/+$/, '')),
  HUB_OIDC_CLIENT_ID: z.string().optional().default('pilotohub'),
  HUB_OIDC_CLIENT_SECRET: z.string().optional().default(''), // vazio = client público (PKCE puro)
  // Rotas da corrida particular (gratuitos, sem chave): OSRM + Nominatim (OpenStreetMap) + BrasilAPI (CEP)
  ROUTING_URL: z.string().optional().transform((v) => (v && /^https?:\/\//.test(v) ? v.replace(/\/+$/, '') : 'https://router.project-osrm.org')),
  GEOCODER_URL: z.string().optional().transform((v) => (v && /^https?:\/\//.test(v) ? v.replace(/\/+$/, '') : 'https://nominatim.openstreetmap.org')),
  CEP_URL: z.string().optional().transform((v) => (v && /^https?:\/\//.test(v) ? v.replace(/\/+$/, '') : 'https://brasilapi.com.br')),
  GROQ_API_KEY: z.string().optional().default(''),
  ADMIN_ACCESS_TOKEN: z.string().optional().default(''),
  ADMIN_OTP_EMAIL: z.string().optional().default(''),
  SUPPORT_EMAIL: z.string().optional().default(''),
  RATE_LIMIT_MAX: z.coerce.number().default(600),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().default(20),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    for (const e of result.error.issues) console.error(`❌ ${e.message}`);
    process.exit(1);
  }
  const env = result.data;
  if (env.APP_ENV === 'prd') {
    if (env.ALLOW_LOCAL_SIGNUP) {
      console.error('❌ [FATAL] ALLOW_LOCAL_SIGNUP não pode estar ligado em prd (contas nascem pelo Hub).');
      process.exit(1);
    }
    if (!env.HUB_OIDC_ISSUER) {
      console.error('❌ [FATAL] HUB_OIDC_ISSUER é obrigatório em prd (o titular entra pelo SSO do Hub).');
      process.exit(1);
    }
    if (!env.HUB_API_KEY) {
      console.error('❌ [FATAL] HUB_API_KEY é obrigatório em prd.');
      process.exit(1);
    }
  }
  return env;
}

export const env = validateEnv();
