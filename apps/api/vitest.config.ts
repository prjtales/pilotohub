import { defineConfig } from 'vitest/config';

// Testes de integracao usam o banco pilotohub_test (nunca o de dev).
export default defineConfig({
  test: {
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      APP_ENV: 'dev',
      DATABASE_URL: 'postgresql://postgres:123456@localhost:5432/pilotohub_test?schema=public',
      JWT_SECRET: 'test-only-jwt-secret-pilotohub-change-me-0123456789abcdef',
      JWT_EXPIRES_IN: '7d',
      ENCRYPTION_KEY: 'test-only-encryption-key-pilotohub-32chars',
      WEB_ORIGIN: 'http://localhost:3250',
      ALLOW_LOCAL_SIGNUP: 'true',
      TRIAL_DAYS: '15',
      HUB_API_KEY: 'test-hub-api-key',
      HUB_API_URL: '',
      HUB_OIDC_ISSUER: 'http://hub.test',
      HUB_OIDC_CLIENT_ID: 'pilotohub',
      GROQ_API_KEY: '',
      ADMIN_ACCESS_TOKEN: 'test-admin-access-token',
      ADMIN_OTP_EMAIL: 'admin@pilotohub.local',
      SUPPORT_EMAIL: 'suporte@pilotohub.local',
      COOKIE_NAME: 'pilotohub_token',
      ADMIN_COOKIE_NAME: 'pilotohub_admin_token',
    },
  },
});
