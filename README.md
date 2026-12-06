# Afiliado HUB v2

Plataforma completa de curadoria, conversão, espelhamento e disparo inteligente de ofertas de afiliados via **WhatsApp** e **Telegram**, construída em TypeScript com arquitetura orientada a filas.

> A versão legada (`v1`) está preservada na tag `v1-legacy`.

---

## 🧱 Arquitetura v2

Monorepo com **npm workspaces** rodando em um único processo Node.js em produção (API + sessões Baileys/Telegram + workers BullMQ):

```
affiliate-HUB/
├── packages/shared/       # Schemas Zod, tipos compartilhados e renderer de templates
├── apps/server/           # Fastify 5, Prisma 6 (PostgreSQL), BullMQ (Redis), Baileys 7, Grammy/GramJS, Gemini
│   ├── prisma/            # schema.prisma + migrations (0001_init, 0002_watchlist)
│   ├── src/platforms/     # Shopee, KaBuM!/AWIN, Mercado Livre, Amazon, Magalu, AliExpress
│   ├── src/domain/        # Deals (score + desconto inflado), espelhamento, IA, agenda, encurtador, comissões, watchlist
│   ├── src/channels/      # WhatsApp (Baileys 7 + comandos DM) e Telegram (Bot + GramJS)
│   ├── src/queues/        # discover, mirror, planner, send, maintenance, commissions
│   └── src/http/          # REST API tipada com Zod, Auth HMAC + Argon2, WebSocket /ws, /r/:code
└── apps/web/              # Dashboard React 18 + Vite + Tailwind 3.4 + TanStack Query + Recharts
```

---

## ✨ Funcionalidades

- **6 Lojas Suportadas**:
  - **Shopee Open API** (GraphQL oficial `productOfferV2` + `generateShortLink` com `subIds` + `conversionReport`)
  - **KaBuM! / AWIN** (Catálogo v2 com prioridade PIX + Link Builder AWIN `tidd.ly` / fallback `cread.php` + transações AWIN)
  - **Mercado Livre** (Conversão/espelhamento anti-ban com extração de `matt_word` e `matt_tool` via link `meli.la`)
  - **Amazon Associados** (Parser `/dp/ASIN` + tag `?tag=`)
  - **Parceiro Magalu** (Normalização para `magazinevoce.com.br/magazine{loja}/...`)
  - **AliExpress Portals** (Assinatura HMAC-SHA256 + `aliexpress.affiliate.link.generate`)
- **Score de Oferta e Proteção contra Desconto Falso**:
  - Salva snapshots de preço a cada observação (`PriceSnapshot`) e calcula mediana, mínimo e máximo de 30 dias.
  - Detecta automaticamente `desconto_inflado`, `menor_preco_30d`, `alta_comissao` e `sem_historico`.
- **Conversor Global e via DM do WhatsApp**:
  - Cole qualquer URL (inclusive encurtadas como `meli.la`, `shope.ee`, `amzn.to`, `tidd.ly`) no painel ou em DM/self-chat no WhatsApp.
  - Comandos via WhatsApp para números autorizados: enviar URL (retorna preview + link), `!postar`, `!status`, `!pausar`, `!retomar`, `!ajuda`.
- **Espelhamento (WhatsApp e Telegram)**:
  - Monitora grupos do WhatsApp (somente leitura) e canais do Telegram (opcional via GramJS).
  - Modos de reescrita: `Manter texto` (substitui o link e limpa convites/links não suportados conforme filtro), `Template` ou `IA Gemini`.
- **Copy com IA (Gemini)**:
  - Gera apenas hook e 1–2 frases curtas via `@google/genai`, com sanitização que bloqueia preços/descontos/URLs alucinados.
- **Agendamento Avançado por Canal**:
  - Janelas por dia da semana e horário, intervalo mínimo + jitter aleatório, limite diário, filtros de loja/score/desconto/keywords e Quiet Hours por timezone.
- **Métricas, Encurtador (`/r/:code`), Comissões e Watchlist**:
  - Rastreamento de cliques (desativado automaticamente para Mercado Livre), importação diária de comissões Shopee/AWIN atribuídas por canal e alertas de queda de preço.
- **Segurança**:
  - Credenciais das lojas criptografadas em repouso no PostgreSQL com **AES-256-GCM** (`ENCRYPTION_KEY`), senha admin com Argon2, sessão HMAC `httpOnly` e rate limit.

---

## 🚀 Deploy em VPS com EasyPanel (Docker)

### 1. Crie os bancos no EasyPanel
No seu projeto do EasyPanel, crie dois serviços de banco de dados:
1. **PostgreSQL 16** (anote a Connection String interna, ex: `postgresql://postgres:SENHA@nome-do-postgres:5432/afiliadohub`).
2. **Redis 7** (anote a URL interna, ex: `redis://nome-do-redis:6379` ou com senha `redis://:SENHA@nome-do-redis:6379`).

### 2. Crie o serviço App
1. Adicione um serviço **App** apontando para este repositório GitHub na **branch `v2`**.
2. Em **Build**, selecione **Dockerfile** (`./Dockerfile`), expondo a porta **`3000`**.
3. Em **Storage / Volumes**, adicione obrigatoriamente um volume persistente montado em **`/data`** (para não perder o pareamento do WhatsApp ao reiniciar ou atualizar o container).

### 3. Gere as chaves de segurança
Execute no seu terminal local (Node.js) ou no terminal da VPS:

```bash
node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64'))"
```
*(Alternativa via OpenSSL: `openssl rand -hex 32` para `SESSION_SECRET` e `openssl rand -base64 32` para `ENCRYPTION_KEY`.)*

### 4. Configure as Variáveis de Ambiente no EasyPanel

```env
NODE_ENV=production
PORT=3000
LOG_LEVEL=info
DATA_DIR=/data
PUBLIC_URL=https://seu-dominio.com

DATABASE_URL=postgresql://usuario:senha@postgres:5432/afiliadohub
REDIS_URL=redis://redis:6379

ADMIN_EMAIL=seu-email@dominio.com
ADMIN_PASSWORD=uma-senha-bem-forte

SESSION_SECRET=cole_os_64_chars_hex_aqui
ENCRYPTION_KEY=cole_a_chave_base64_32_bytes_aqui

# Opcionais
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
TELEGRAM_BOT_TOKEN=
TELEGRAM_API_ID=
TELEGRAM_API_HASH=
```

### 5. Domínio, HTTPS e Healthcheck
1. Aponte seu domínio com HTTPS automático do EasyPanel para a porta `3000` (certifique-se de que WebSocket `/ws` esteja habilitado — o Nginx/Traefik padrão do EasyPanel já suporta).
2. Faça o **Deploy**. O container executará automaticamente `npx prisma migrate deploy` e iniciará o servidor.
3. Confira o endpoint `https://seu-dominio.com/healthz` — ele deve responder `{"status":"ok","db":"ok","redis":"ok"}`.

### 6. Primeiro Acesso e Configuração das Contas
1. Acesse `https://seu-dominio.com` e entre com `ADMIN_EMAIL` e `ADMIN_PASSWORD`.
2. Crie um **Workspace** (ex: `Tech & Ofertas`).
3. Na aba **WhatsApp**, clique em **Conectar WhatsApp** e escaneie o QR Code ao vivo (mantenha **Warmup** ligado nos primeiros dias se o chip for novo).
4. Na aba **Canais**, carregue os grupos da sessão e adicione apenas os grupos onde o número é administrador.
5. Na aba **Plataformas**:
   - **Shopee**: informe `App ID` e `Secret` da Open API e clique em **Testar**.
   - **KaBuM! / AWIN**: informe seu `Publisher ID` (e opcionalmente `AWIN API Token` para links `tidd.ly` e importação de comissões) e clique em **Testar**.
   - **Mercado Livre**: gere um link oficial `meli.la` no Link Builder do ML, cole no campo indicado para extrair `matt_word` e `matt_tool`. Em seguida, converta um produto de teste, abra o link gerado em uma aba anônima e confirme no painel de afiliados do ML no dia seguinte se o clique foi contabilizado.

---

## 💻 Desenvolvimento Local

1. Suba PostgreSQL 16 e Redis 7:

   ```bash
   docker compose -f docker-compose.dev.yml up -d
   ```

2. Configure o `.env` a partir do `.env.example` (preenchendo `SESSION_SECRET` e `ENCRYPTION_KEY`).

3. Instale dependências, gere o Prisma Client e rode as migrations:

   ```bash
   npm install
   npm run prisma:generate
   npm run prisma:migrate:deploy
   ```

4. Inicie o servidor e o frontend em terminais separados:

   ```bash
   npm run dev
   npm run dev:web
   ```

5. Scripts úteis:

   ```bash
   npm run typecheck             # Verifica tipos em shared, server e web
   npm test                      # Executa todos os testes unitários (Vitest)
   npm run build                 # Compila server (tsup) e web (vite)
   npm run smoke -w apps/server  # Teste leve no catálogo público da KaBuM!
   ```

---

## 🛡️ Checklist Anti-Ban (Mercado Livre & WhatsApp)

### Proteções já embutidas no sistema
- **Sem busca/scraping em massa no Mercado Livre**: busca automática e Watchlist periódica são bloqueadas para o ML. Ofertas do ML entram apenas via Conversor, Espelhamento ou cadastro manual.
- **1 requisição com parada imediata**: ao resolver um link ML, o servidor aplica rate limit global (1 req a cada 4 s, concorrência 1), cache de 6 h no Redis e **para imediatamente** sem retry se receber 403/captcha.
- **Links ML 100% oficiais**: links do Mercado Livre **nunca** passam pelo encurtador `/r/:code`, preservando o domínio original com `matt_word` e `matt_tool`.
- **`#publi` obrigatório no ML**: posts do Mercado Livre sempre incluem divulgação (`#publi`), mesmo que desativada no workspace.
- **Cap diário do ML**: limite configurável `mlMaxPostsPerDay` (padrão `40`/dia por workspace).
- **Anti-ban WhatsApp**: simulação de digitação (`composing` 2–4 s), espaçamento aleatório de 6–20 s entre envios, teto horário de `60 msg/h`, teto diário configurável (`50 msg/dia` em modo `warmup`) e pausa automática de 30 min se ocorrer `rate-overlimit`/429.
- **Espelhamento somente-leitura**: o bot nunca envia mensagens, recibos ou presença nos grupos cadastrados como `Source`.

### Boas práticas operacionais para você seguir
1. **Poste apenas em grupos próprios** onde você é administrador e os membros entraram voluntariamente para receber promoções (nunca faça spam em grupos de terceiros).
2. **Use `Warmup` em números novos**: ative o modo Warmup na aba WhatsApp durante as primeiras 1–2 semanas.
3. **Respeite o horário silencioso (`Quiet Hours`)**: mantenha a janela padrão `23:00`–`08:00` para evitar denúncias de membros à noite.
4. **Valide sua atribuição do ML**: após configurar o link `meli.la` de exemplo, confira em aba anônima e valide no relatório do Mercado Livre no dia seguinte antes de escalar o volume.
5. **Não clique nos seus próprios links para comprar** (auto-indicação viola os Termos dos programas de afiliados).
