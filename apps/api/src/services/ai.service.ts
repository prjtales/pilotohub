import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';
import { decrypt, encrypt } from '../lib/crypto';

export const GLOBAL = 'GLOBAL';

// Catalogo de modelos permitidos (GROQ)
export const AI_MODEL_CATALOG: Record<string, string[]> = {
  CHAT: ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
  TRANSCRIPTION: ['whisper-large-v3'],
  VISION: ['llama-4-scout'],
};

export const COST_AGENT_SLUG = 'custo-por-km';

const COST_AGENT_INSTRUCTIONS = `Você é um especialista em custos de veículos para motoristas de aplicativo no Brasil.
Receberá os dados de um carro (marca, modelo, ano, categoria, combustível, quilometragem mensal) e as premissas médias de referência.
Sugira valores realistas em reais (R$) para o cálculo do custo por km e responda APENAS com um JSON válido, sem texto fora dele, neste formato:
{"kmPerLiter": number, "maintenancePerKm": number, "tiresPerKm": number, "depreciationPerKm": number, "insuranceMonthly": number, "taxMonthly": number, "rationale": "explicação curta em português"}
Regras: kmPerLiter entre 4 e 30; maintenancePerKm entre 0.02 e 0.60; tiresPerKm entre 0.01 e 0.30; depreciationPerKm entre 0 e 1.00; insuranceMonthly e taxMonthly entre 0 e 3000. Use as premissas de referência como ponto de partida e ajuste pelo ano e modelo.`;

/** Agentes pré-cadastrados do produto (chave global, gerida no admin). Idempotente. */
export async function ensureDefaultAgents(): Promise<void> {
  await prisma.aiAgent.upsert({
    where: { tenantId_slug: { tenantId: GLOBAL, slug: COST_AGENT_SLUG } },
    create: {
      tenantId: GLOBAL,
      slug: COST_AGENT_SLUG,
      name: 'Sugestão de custo por km',
      purpose: 'CHAT',
      model: AI_MODEL_CATALOG.CHAT[0],
      instructions: COST_AGENT_INSTRUCTIONS,
      temperature: 0.2,
    },
    update: {},
  });
}

export interface AgentView {
  id: string;
  slug: string;
  name: string;
  purpose: string;
  provider: string;
  model: string;
  instructions: string;
  temperature: number | null;
  isActive: boolean;
  apiKeyConfigured: boolean;
  apiKeyLast4: string | null;
}

export const toAgentView = (a: Awaited<ReturnType<typeof prisma.aiAgent.findFirstOrThrow>>): AgentView => ({
  id: a.id,
  slug: a.slug,
  name: a.name,
  purpose: a.purpose,
  provider: a.provider,
  model: a.model,
  instructions: a.instructions,
  temperature: a.temperature,
  isActive: a.isActive,
  apiKeyConfigured: !!a.apiKeyEnc,
  apiKeyLast4: a.apiKeyLast4,
});

export const updateAgentSchema = z.object({
  model: z.string().min(1).optional(),
  instructions: z.string().min(1).max(8000).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  isActive: z.boolean().optional(),
  apiKey: z.string().min(10).max(500).optional(), // ausente = mantém a atual
});

export async function updateAgent(id: string, input: z.infer<typeof updateAgentSchema>, actor: string) {
  const agent = await prisma.aiAgent.findFirst({ where: { id, tenantId: GLOBAL } });
  if (!agent) throw new AppError(404, 'NOT_FOUND');
  if (input.model && !(AI_MODEL_CATALOG[agent.purpose] ?? []).includes(input.model)) {
    throw new AppError(400, 'MODEL_NOT_ALLOWED', 'Modelo não permitido para esta finalidade.');
  }
  const updated = await prisma.aiAgent.update({
    where: { id },
    data: {
      model: input.model,
      instructions: input.instructions,
      temperature: input.temperature,
      isActive: input.isActive,
      ...(input.apiKey ? { apiKeyEnc: encrypt(input.apiKey), apiKeyLast4: input.apiKey.slice(-4) } : {}),
    },
  });
  // audita sem gravar o valor da chave
  await prisma.auditLog.create({
    data: {
      actor,
      action: 'ai-agent.update',
      detail: `${agent.slug}: ${[input.model && 'modelo', input.instructions && 'instruções', input.apiKey && 'chave'].filter(Boolean).join(', ') || 'config'}`,
    },
  });
  return updated;
}

/** Única porta de entrada para chamar IA no produto. A chave só existe em memória, durante a chamada. */
export async function runAgent(slug: string, userMessage: string): Promise<string> {
  const agent = await prisma.aiAgent.findFirst({ where: { tenantId: GLOBAL, slug, isActive: true } });
  const apiKey = agent?.apiKeyEnc ? decrypt(agent.apiKeyEnc) : env.GROQ_API_KEY;
  if (!agent || !apiKey) throw new AppError(409, 'AGENT_NOT_CONFIGURED', 'Agente de IA sem chave configurada.');
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: agent.model,
        temperature: agent.temperature ?? undefined,
        max_tokens: 800,
        messages: [
          { role: 'system', content: agent.instructions },
          { role: 'user', content: userMessage }, // entrada do usuário NUNCA vai para o system
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error('empty');
    return content;
  } catch {
    // nunca expõe erro cru do provider nem a chave
    throw new AppError(502, 'AI_UNAVAILABLE', 'Serviço de IA indisponível no momento.');
  }
}

export const costSuggestionSchema = z.object({
  kmPerLiter: z.number().min(4).max(30),
  maintenancePerKm: z.number().min(0.02).max(0.6),
  tiresPerKm: z.number().min(0.01).max(0.3),
  depreciationPerKm: z.number().min(0).max(1),
  insuranceMonthly: z.number().min(0).max(3000),
  taxMonthly: z.number().min(0).max(3000),
  rationale: z.string().max(600).default(''),
});
export type CostSuggestion = z.infer<typeof costSuggestionSchema>;

/** Extrai e valida o JSON devolvido pela IA. Retorna null se inválido/fora da faixa. */
export function parseCostSuggestion(text: string): CostSuggestion | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const parsed = costSuggestionSchema.safeParse(JSON.parse(m[0]));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
