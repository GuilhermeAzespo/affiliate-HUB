# Afiliado HUB v2

Plataforma de automação e curadoria de ofertas para afiliados via **WhatsApp** e **Telegram**, construída em TypeScript com Fastify, Prisma (PostgreSQL), BullMQ (Redis) e React.

> **Em construção (branch `v2`)** — A versão anterior (`v1`) está preservada na tag `v1-legacy`.

## Arquitetura

Monorepo com npm workspaces:

- `packages/shared` — Schemas Zod e tipos compartilhados entre backend e frontend
- `apps/server` — API Fastify 5, sessões WhatsApp (Baileys 7), adaptadores de lojas e workers BullMQ
- `apps/web` — Dashboard React + Vite + Tailwind *(Fase 2)*

## Requisitos

- Node.js 22+
- PostgreSQL 16+
- Redis 7+

## Desenvolvimento local

1. Suba PostgreSQL e Redis via Docker:

   ```bash
   docker compose -f docker-compose.dev.yml up -d
   ```

2. Copie `.env.example` para `.env` e gere `SESSION_SECRET` e `ENCRYPTION_KEY`:

   ```bash
   cp .env.example .env
   node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
   node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64'))"
   ```

3. Instale dependências, aplique migrations e rode o servidor:

   ```bash
   npm install
   npm run prisma:generate
   npm run prisma:migrate:deploy
   npm run dev
   ```
