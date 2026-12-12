# PilotoHub — Plano de Implementação (v2)

Referência: https://drivh.app/ (landing pública; o painel logado não foi acessado).
Padrão técnico: stack SynteraHub (Next.js + Fastify + Prisma 5 + PostgreSQL, GROQ, YCloud; pagamentos ficam no SynteraHub, o portal não tem chaves ASAAS).

## Status da implementação (2026-12-11)

| Parte | Estado |
|---|---|
| Banco local `pilotohub_dev` / `pilotohub_test` + migração `init` | feito |
| API (auth, Hub provision/status/purge, entitlement, custos + IA, métricas, relatórios/PDF, Copiloto, admin) | feito — 42 testes + 6 do shared passando |
| Portal web (todas as telas + admin MFA) | feito — testado no navegador em dev (cadastro → veículo → sugestão de custo → corrida → dashboard → Copiloto → admin), sem overflow a 375px |
| Android (Kotlin) | código escrito, **não compilado nem testado** (sem JDK/Android SDK neste ambiente) |

**Clientes e faturas Pix (novo):** cadastro de clientes, corrida particular vinculada ao cliente, fatura com QR Code Pix (BR Code estático gerado a partir da chave do motorista; sem confirmação automática — o motorista marca como paga), link público `/fatura/<token>` e envio por WhatsApp (link wa.me; envio automático via YCloud fica pós-MVP). Menu do portal separado em Operação / Administração (Cadastros e Relatórios) / Conta.

**Pendências em aberto:** contrato/catálogo de planos do Hub (`plan_code`) e formato real da resposta de entitlement (hoje é suposição: `active` ou `status`); acesso à Driver API da Uber (pedir em paralelo; hoje só importação de CSV); SMTP para o OTP do admin em hml/prd; página "API Tokens" do admin; chave GROQ global (cadastrar em `/admin/ia`); premissas de custo são valores estimados; parsers do Android precisam ser calibrados com ofertas reais (Uber/99); WhatsApp/IA (YCloud) pós-MVP.

## 0. Decisões já tomadas

| # | Decisão |
|---|---|
| 1 | Android **nativo em Kotlin** (exceção deliberada à regra "sem apps nativos" da stack) |
| 2 | Uso inicial **apenas no celular do desenvolvedor** (sideload, sem Play Store por enquanto) |
| 3 | PilotoHub é **APP satélite do Hub**: planos, entitlement e assinatura seguem o padrão do Hub |
| 4 | Preços e planos **vêm do padrão da stack/Hub** (não copiar os do DRIVH) |
| 5 | WhatsApp/IA via **YCloud**, **fica para depois do MVP** |
| 3b | Assinatura **somente Caminho A** (via Hub, PF e PJ). Sem Caminho B: o app não cria assinatura nem implementa `subscriptions/register` |
| 6 | Cálculo de métricas, custos automáticos por IA e tentativa de importar dados da Uber entram no escopo |

## 1. O que o DRIVH tem (inventário)

- **Copiloto (Android):** overlay sobre Uber/99/inDrive/iFood com R$/km, R$/hora, lucro e veredito Boa/Atenção/Ruim.
- **Financeiro:** dashboard (Hoje/Semana/Mês, comparativo), extrato de ganhos e gastos, metas, custo do veículo, relatórios com insights e PDF, corrida particular (simulador e taxímetro), IA no WhatsApp.
- **Planos:** grátis + mensal/anual/vitalício, PIX na web.

## 2. Escopo do PilotoHub

| Parte | Escopo |
|---|---|
| **Web (portal)** | Todo o controle financeiro + custos do carro + métricas + assinatura/conta + admin |
| **App Android** | **Somente** ler a corrida e indicar Boa / Atenção / Ruim (+ login e sincronização das configurações). Sem financeiro no app |

## 3. Métricas calculadas para o motorista (novo, pedido do usuário)

Todas por dia/semana/mês/período, filtráveis por app (Uber, 99, inDrive, iFood):

| Métrica | Fórmula |
|---|---|
| Média do **bruto por km** do dia | ganhos brutos do dia ÷ km rodados do dia |
| Média do **líquido por km** do dia | (ganhos − custos do dia) ÷ km rodados do dia |
| **Preço do km por corrida** | valor da corrida ÷ km da corrida (ranking melhores/piores corridas) |
| Bruto e líquido por **hora** | ganhos (ou líquido) ÷ horas das corridas importadas |
| Custo por km real | custos (combustível + manutenção + fixos rateados) ÷ km |
| Lucro/margem | líquido ÷ bruto |
| Melhor dia/horário, app que mais paga, comparativo com período anterior | agregações sobre corridas e jornadas |

**Modelo necessário:** o app precisa de `Trip` (corrida: app, valor, km, minutos, data/hora) além de `Transaction` — sem corrida por corrida não existe "preço do km por corrida". Fontes de `Trip`: (a) lançamento manual/rápido, (b) importação da Uber (seção 5), (c) opcional: histórico das corridas aceitas lidas pelo Copiloto Android (com consentimento).

## 4. Custos do carro: manual + automático com IA (novo)

**Controle manual:** lançamentos de combustível (litros, preço, odômetro), manutenção (tipo, km, valor), fixos (aluguel, seguro, IPVA, financiamento, lavagem), com odômetro para calcular consumo real (km/l) e alertas de manutenção por km (óleo, pneus, freios, correia).

**Modo automático (custo por km por premissas):**
1. Tabela de **premissas pré-cadastradas** (seed, editável pelo admin): por categoria/modelo de carro e combustível — consumo médio (km/l), custo de manutenção por km (óleo, pneus, freios, revisões), depreciação por km, seguro/IPVA mensal rateado por km/mês.
2. O motorista informa o carro (marca, modelo, ano, combustível, se é próprio/alugado, km/mês estimado, preço do combustível).
3. A **IA sugere** os valores de cada premissa para aquele carro (via agente `custo-por-km` em `runAgent`, GROQ, chave/modelo/instruções pré-cadastrados em Configurações › Agentes de IA). Saída em JSON validado por Zod, com faixa de sanidade (valores fora da faixa são rejeitados).
4. O motorista **revisa e confirma** (a IA nunca grava sozinha); o resultado é o `custo_por_km` usado pelo Copiloto e pelos relatórios, versionado (histórico de quando mudou).
5. Recalcular quando os dados reais (consumo medido, manutenção lançada) divergirem das premissas — IA sugere o ajuste, usuário aprova.

⚠ A IA no MVP é só o agente de custo por km (chat/WhatsApp fica para depois). Preço do combustível: informado pelo usuário no MVP (consulta automática de preço, ex. ANP, = decisão futura).

## 5. Trazer dados da Uber (pesquisado)

- **Uber Driver API existe** ([developer.uber.com/products/drivers](https://developer.uber.com/products/drivers)): endpoints `GET /v1/partners/trips` (corridas) e `GET /v1/partners/payments` (pagamentos), via OAuth com consentimento do motorista (escopos `partner.trips`, `partner.payments`). **Mas o acesso é limitado** e liberado por formulário de solicitação à Uber — não é aberto a qualquer app.
- **99, inDrive, iFood:** não encontrei API pública para motoristas.
- **Estratégia em camadas** (começar pela mais viável):
  1. **Importação de arquivos** — o motorista baixa o extrato/dados da Uber (relatório semanal ou "baixar meus dados", direito de portabilidade da LGPD) e importa CSV/PDF no portal; parser por formato. Funciona hoje, sem aprovação.
  2. **Solicitar acesso à Driver API da Uber** em paralelo (prazo e aprovação incertos). Se liberada: conector OAuth no módulo `integracoes` (saída, tokens cifrados aes-256-gcm).
  3. **Leitura de tela no Android** (a tela de ganhos/histórico da Uber via o mesmo AccessibilityService) como alternativa frágil — só se as anteriores não bastarem.
- Fonte a confirmar com a Uber: escopo exato dos campos (km por corrida existe?) — sem km por corrida não há "preço do km por corrida" via API.

## 6. Arquitetura

```
pilotohub/
├── apps/
│   ├── web/        Next.js (App Router) — portal + /admin (admin.dominio)
│   ├── api/        Fastify — toda a lógica de negócio (web e Android consomem)
│   └── android/    Kotlin + Jetpack Compose — Copiloto
├── packages/shared/   Schemas Zod e tipos
├── prisma/
├── .env.dev / .env.hml / .env.prd / .env.example   (raiz)
└── docs/
```

**Integração com o Hub (contrato do skill, Parte A):** `POST /internal/v1/provision | status-changed | purge` com HMAC `X-Syntera-Signature`, idempotência por `event_id` (`HubEventProcessado`), resposta 2xx < 3 s, `tenantId = Account.id` do Hub, consulta de entitlement com cache de 5 min, telemetria (heartbeat/error/usage), purge apaga tudo (inclui `AiAgent`, tokens, integrações). Variáveis `HUB_API_URL` e `HUB_API_KEY`. Cadastro em Admin › Apps do Hub.

**Assinatura:** menu Assinatura na ordem fixa (status → planos mensal + anual → selo de pagamento seguro → dados da conta; e-mail/CPF readonly). Trial de 15 dias. Planos (`plan_code`) e preços vêm do catálogo do Hub — não definir no código.

**Módulos da API:** `administracao`, `auth`, `hub` (webhooks/entitlement/telemetria), `veiculo`, `custos` (combustível, manutenção, fixos, premissas), `lancamentos`, `corridas` (Trip), `jornadas`, `metas`, `metricas`/`relatorios`, `corrida-particular`, `copiloto` (config + avaliação), `importacao` (Uber), `ia`/`ai-agents`, `notificacoes`, `integracoes`, `suporte`.

**Modelo de dados (Prisma, tudo com `tenantId`):** `Vehicle`, `CostAssumption` (premissas por categoria, seed), `VehicleCostProfile` (custo/km versionado, origem MANUAL|IA), `FuelEntry`, `MaintenanceEntry`, `FixedCost`, `Transaction`, `Category`, `Trip`, `Shift`, `Goal`, `CopilotSettings`, `ImportJob`, `Subscription`, `HubEventProcessado`, `AiAgent`, `Notification`, `ApiToken`, `SupportTicket`, `AuditLog`.

**Lógica do Copiloto (no aparelho, offline, < 1 s):**
```
ganho/km = valor / km ; ganho/hora = valor / (min/60)
custo = km × custo_por_km (vem do VehicleCostProfile) ; lucro = valor − custo
BOA: ganho/km ≥ min_km E ganho/hora ≥ min_hora
ALERTA: atende só um dos dois / dentro da margem de tolerância
RUIM: abaixo dos dois mínimos ou lucro ≤ 0
```
O app nunca toca/aceita corrida — só exibe o veredito. Configuração baixada da API e cacheada.

## 7. Fases

**Fase 0 — Fundação (1 sem):** monorepo, Prisma/PostgreSQL, Fastify + JWT, Next.js + NextAuth, tema claro/escuro, shell (sidebar, sino, rodapé), `APP_ENV`, três `.env`, PWA, Vitest.

**Fase 1 — Hub + conta (1–2 sem):** webhooks `provision/status-changed/purge`, entitlement, telemetria, login, trial 15 dias, menu Assinatura (dados vêm do SynteraHub), conta, admin com MFA, API Tokens, Ajuda & Suporte. *(Depende de eu receber o contrato atualizado do Hub; ver pendências.)*

**Fase 2 — Núcleo financeiro (3–4 sem):** veículo, lançamentos de ganhos/gastos, corridas (Trip), jornadas, metas, extrato, dashboard com as métricas da seção 3.

**Fase 3 — Custos do carro (2–3 sem):** combustível, manutenção e fixos com odômetro, alertas de manutenção, premissas pré-cadastradas, agente de IA `custo-por-km` com sugestão + confirmação.

**Fase 4 — App Android Copiloto (4–5 sem, pode rodar em paralelo à Fase 2):** login/sync, `AccessibilityService` para Uber e 99 (protótipo primeiro), parsers, motor de cálculo, overlay, permissões guiadas (acessibilidade, overlay, bateria), tela de teste; inDrive/iFood depois. Instalação direta no seu celular (APK), sem Play Store.

**Fase 5 — Relatórios e Uber (2–3 sem):** relatórios com comparativo, insights e PDF; corrida particular (simulador/taxímetro); importação CSV/PDF da Uber; pedido de acesso à Driver API.

**Fase 6 — Hardening (1–2 sem):** checklist de testes, revisão de `tenantId`, LGPD (purge), `scripts/prd.sh`, deploy VPS.

**Depois do MVP:** WhatsApp (YCloud) + IA conversacional, conector da Driver API (se aprovada), Play Store (declaração de AccessibilityService), iOS fora de escopo.

**MVP:** Fases 0 → 1 → 2 → 3 + Android (Fase 4), ~12–14 semanas.

## 8. Riscos

- Parsers do Copiloto quebram quando Uber/99 mudarem a tela (aceitável: uso só no seu celular; manter telemetria de falha).
- ToS de Uber/99 sobre leitura de tela — uso pessoal reduz, não elimina o risco; não automatizar toques.
- Driver API da Uber: acesso restrito e sem prazo; importação por arquivo é o plano B principal.
- Custo/km por IA é estimativa: sempre mostrar como sugestão com origem e confirmação do usuário.
- Restrições de bateria do fabricante no Android (whitelist).

## 9. Pendências a confirmar (para não presumir)

1. **Contrato atual do Hub:** assinatura definida como **só Caminho A**. Falta acesso ao monorepo do Hub (`apps/portal-api`, `docs/`) ou o `plan_code`/catálogo de planos, e o cadastro do app em Admin › Apps do Hub (slug, chave `HUB_API_KEY`). Na tela Assinatura do app, "Gerenciar assinatura" e a contratação levam ao portal do Hub.
2. **Chave de IA:** ✅ decidido — chave **global do produto** (agente `custo-por-km` cadastrado no admin, `tenantId` fixo; tela em Agentes de IA no painel admin; motorista não vê nem informa chave). Rate limit por tenant nas chamadas de IA.
3. **Repositório:** ✅ decidido — repo próprio (este), estrutura `apps/web` + `apps/api` + `apps/android`. Integra com o Hub só pelo contrato S2S.
