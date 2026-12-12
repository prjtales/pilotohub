import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  APP_ENV: z.enum(['dev', 'hml', 'prd'], {
    errorMap: () => ({ message: '[FATAL] APP_ENV inválido ou ausente (dev | hml | prd).' }),
  }),
  DATABASE_URL: z.string().min(1, '[FATAL] DATABASE_URL ausente.'),
  JWT_SECRET: z.string().min(32, '[FATAL] JWT_SECRET precisa de ao menos 32 caracteres.'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  API_PORT: z.coerce.number().default(3001),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  ENCRYPTION_KEY: z.string().min(16, '[FATAL] ENCRYPTION_KEY ausente ou curta.'),
  ALLOW_LOCAL_SIGNUP: bool,
  TRIAL_DAYS: z.coerce.number().default(15),
  HUB_API_URL: z.string().optional().default(''),
  HUB_API_KEY: z.string().optional().default(''),
  HUB_API_KEY_PREVIOUS: z.string().optional().default(''),
  HUB_PORTAL_URL: z.string().optional().default(''),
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
    for (const e of result.error.errors) console.error(`❌ ${e.message}`);
    process.exit(1);
  }
  const env = result.data;
  if (env.APP_ENV === 'prd') {
    if (env.ALLOW_LOCAL_SIGNUP) {
      console.error('❌ [FATAL] ALLOW_LOCAL_SIGNUP não pode estar ligado em prd (contas nascem pelo Hub).');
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
