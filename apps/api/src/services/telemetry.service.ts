import { env } from '../config/env';

async function send(path: string, body: unknown) {
  if (!env.HUB_API_URL || !env.HUB_API_KEY) return;
  try {
    await fetch(`${env.HUB_API_URL}/internal/v1/telemetry/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-syntera-api-key': env.HUB_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // fire-and-forget: telemetria nunca derruba o app
  }
}

export const sendError = (message: string) => send('error', { app_slug: 'pilotohub', message });
export const sendUsage = (metric: string, value: number) => send('usage', { app_slug: 'pilotohub', metric, value });

export function startHubHeartbeat() {
  if (!env.HUB_API_URL) return;
  const beat = () => void send('heartbeat', { app_slug: 'pilotohub', env: env.APP_ENV });
  beat();
  setInterval(beat, 5 * 60 * 1000).unref();
}
