# PilotoHub

Ganhos, despesas e custo real por km para motoristas de app + Copiloto Android que lê a oferta e diz se é boa.
Satélite do SynteraHub (assinatura/entitlement via Hub). Plano completo: [docs/plano-implementacao.md](docs/plano-implementacao.md).

```
apps/api       Fastify 5 + Prisma + PostgreSQL (porta 3001)
apps/web       Next.js 15 (porta 3000) — portal do motorista e /admin
apps/android   Kotlin nativo — Copiloto (AccessibilityService + selo)
packages/shared  regra evaluateRide (espelhada em Kotlin)
```

## Rodar em dev

Pré-requisito: PostgreSQL local (usuário `postgres`, senha `123456`).

```powershell
npm install
# bancos pilotohub_dev e pilotohub_test devem existir; depois:
npm run prisma:migrate:dev
npm run dev:api      # http://localhost:3001
npm run dev:web      # http://localhost:3000
```

Cadastro local: `/cadastro` (só com `ALLOW_LOCAL_SIGNUP=true`, nunca em prd). Em produção o usuário nasce via Hub (`/internal/v1/provision`).

Admin: `/admin` → token (`ADMIN_ACCESS_TOKEN` do `.env.dev`) → código de 6 dígitos. Em dev o código aparece no log da API (`[ADMIN OTP]`); em hml/prd exige SMTP (pendente).

## Testes

```powershell
npm run prisma:migrate:test   # uma vez
npm test                      # shared (6) + api (42)
```

## Android (não compilado neste ambiente)

Abra `apps/android` no Android Studio (JDK 17), rode em seu celular (debug permite HTTP para `http://IP-DO-PC:3001`).
No app: entre com o mesmo e-mail/senha do portal, sincronize e ative **Acessibilidade → PilotoHub Copiloto**.
Testes unitários: `RideEvaluatorTest` e `OfferParserTest` (rodar pelo Android Studio / `gradlew test`).

O serviço **só lê** a tela (Uber, 99, inDrive, iFood) e mostra um selo; não clica nem aceita/recusa corridas.
