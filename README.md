<div align="center">

# 🤖 Afiliado HUB v2

**Motor completo de curadoria, conversão, espelhamento e disparo inteligente de ofertas para afiliados via WhatsApp & Telegram.**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22_LTS-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?style=for-the-badge&logo=fastify&logoColor=white)](https://fastify.dev/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![BullMQ + Redis](https://img.shields.io/badge/BullMQ-Redis_7-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://docs.bullmq.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Baileys](https://img.shields.io/badge/WhatsApp-Baileys_7-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![Gemini AI](https://img.shields.io/badge/Gemini-AI_Copy-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Docker Ready](https://img.shields.io/badge/Docker-EasyPanel_Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)](./Dockerfile)

*Construído do zero em monorepo TypeScript orientado a filas. A versão anterior (`v1`) segue preservada na tag [`v1-legacy`](../../releases/tag/v1-legacy).*

</div>

---

## ⚡ Evolução v1 → v2

| Aspecto | Legado (`v1-legacy`) | Novo Motor (`v2`) |
| :--- | :--- | :--- |
| **Linguagem & Arquitetura** | JavaScript puro, Express + `node-cron` em memória | **Monorepo TypeScript** (`@ahub/shared`, `Fastify 5`, filas **BullMQ + Redis**) |
| **Lojas Integradas** | 3 lojas (ML quebrado por 403 `PolicyAgent`, Shopee usando comissão como falso desconto) | **6 lojas**: Shopee, KaBuM!/AWIN, Mercado Livre (Anti-Ban), Amazon, Magalu e AliExpress |
| **Segurança & Banco** | Sessões em memória, credenciais em JSON aberto, `db push --accept-data-loss` | **AES-256-GCM** para segredos, **Argon2** + HMAC `httpOnly`, **Prisma 6** migrations versionadas |
| **Qualidade das Ofertas** | Sem histórico de preço ou filtro real | **Snapshots 90d**, **Deal Score (0–100)** e detector automático de **desconto inflado** |
| **Canais & Automação** | 1 oferta por vez em horário fixo no código | **WhatsApp (Baileys 7) + Telegram Bot**, janelas por dia/hora, jitter, warmup e anti-ban |
| **Produtividade & IA** | Cadastro manual no painel | **Conversor Web + DM WhatsApp**, **Espelhamento** WA/Telegram, **Gemini IA**, **Watchlist**, `/r/:code` e **Comissões** |

---

## 🏗️ Arquitetura e Fluxo de Dados

```mermaid
flowchart LR
    subgraph Entradas["Entradas de Ofertas"]
        SR["Regras de Busca (Shopee / KaBuM!)"]
        CV["Conversor Global (Web & DM WhatsApp)"]
        MR["Espelhamento Somente-Leitura (WA / Telegram)"]
        WL["Watchlist (Queda de Preço)"]
    end

    subgraph Curadoria["Domínio & Inteligência"]
        PS["PriceSnapshot 90d & Mediana 30d"]
        DS["Deal Score 0-100 + Anti-Desconto Inflado"]
        AI["Gemini AI (Hook + Copy Segura)"]
    end

    subgraph Filas["Workers BullMQ (Redis)"]
        QD["discover"]
        QM["mirror"]
        QP["planner (Janelas + Jitter + Caps)"]
        QS["send (Rate Limit + Anti-Ban)"]
        QC["commissions / maintenance"]
    end

    subgraph Saidas["Canais & Rastreio"]
        WA["WhatsApp Grupos (Baileys 7)"]
        TG["Telegram Canais (Grammy Bot)"]
        SL["Encurtador /r/:code (exceto ML)"]
    end

    SR --> QD
    WL --> QC
    MR --> QM
    CV --> PS
    QD --> PS
    QM --> PS
    QC --> PS
    PS --> DS
    DS --> QP
    QP --> QS
    AI --> QS
    QS --> SL
    SL --> WA
    SL --> TG
```

---

## 🛒 Matriz das 6 Lojas Integradas

| Loja | Entrada de Ofertas | Geração de Link de Afiliado | Tracking / Sub-ID | Importação de Comissões |
| :--- | :--- | :--- | :--- | :--- |
| **Shopee** | Busca automática (`productOfferV2`), Conversor, Espelhamento, Watchlist | GraphQL oficial `generateShortLink` (`shope.ee`) com cache 24h | `subIds` por canal (sanitizado) | ✅ Diária via `conversionReport` |
| **KaBuM! (AWIN)** | Catálogo v2 (priorizando preço PIX), Conversor, Espelhamento, Watchlist | AWIN Link Builder (`tidd.ly`) ou fallback `cread.php` (`mid=17729`) | `clickref` por canal | ✅ Diária via AWIN `transactions` |
| **Mercado Livre** | Conversor, Espelhamento, Manual (**sem polling/busca para evitar ban**) | URL canônica + `matt_word` e `matt_tool` extraídos do seu `meli.la` | `matt_word` do workspace (sem encurtador `/r/:code`) | Via painel ML |
| **Amazon Associados** | Conversor, Espelhamento | URL canônica `/dp/ASIN?tag=` | `associateTag` por workspace | Via painel Amazon |
| **Parceiro Magalu** | Conversor, Espelhamento | Normalização para `magazinevoce.com.br/magazine{loja}/...` | `storeSlug` por workspace | Via painel Magalu |
| **AliExpress Portals** | Conversor, Espelhamento | Open Platform `aliexpress.affiliate.link.generate` (HMAC-SHA256) | `tracking_id` por workspace | Via painel Portals |

---

## 🖥️ A Nova Cara do Painel (`apps/web`)

Interface escura, responsiva e 100% em português com atualizações em tempo real via **WebSocket (`/ws`)**:

### Telas Globais
- **Dashboard & Métricas (`7d` / `30d`)**: KPIs em tempo real (*Enviadas Hoje*, *Cliques Rastreados*, *Comissões R$*, *Watchlist / Fila*), gráfico de linha diário, gráficos comparativos por loja e por canal, tabela **Top Produtos** e histórico de comissões importadas com botão de sincronização manual.
- **Workspaces**: gerencie nichos totalmente isolados (Tech, Casa, Beleza...), cada um com sua própria sessão WhatsApp, contas de afiliado, regras e canais.
- **Conversor de Links**: cole qualquer URL (inclusive links encurtados como `meli.la`, `shope.ee`, `amzn.to`, `tidd.ly`), adicione cupom opcional, visualize o preview exato do WhatsApp e aprove com prioridade máxima (`100`) em 1 clique.
- **Telegram**: configure o Token do `@BotFather` para publicar em canais e conecte opcionalmente sua conta de usuário (`GramJS`, com suporte a código e 2FA) para espelhar canais.
- **Histórico de Produto (`/products/:id`)**: gráfico de linha de até 90 dias com mínimo, mediana e máximo dos últimos 30 dias.

### As 9 Abas de Cada Workspace
1. **Ofertas**: inbox paginada com filtros por status, loja, score mínimo e busca; badges de alerta (`Menor preço 30d`, `Desconto inflado`, `Alta comissão`); edição rápida de preço, cupom e copy com botão **"Gerar copy com IA"**; ações em massa e **"Enviar agora"**.
2. **Canais**: seleção ao vivo de grupos do WhatsApp (com alerta `não é admin`) e cadastro de canais do Telegram; editor completo de **janelas por dia/hora**, **intervalo mínimo**, **jitter aleatório**, **teto diário** e **filtros de palavras-chave/preço**.
3. **Espelhamento**: monitore grupos do WhatsApp (somente leitura) e canais do Telegram com política para links não suportados (*remover link extra/convite* ou *descartar mensagem*) e 3 modos de reescrita (`Manter texto original`, `Template` ou `IA Gemini`).
4. **Regras de Busca**: agendamento recorrente por palavras-chave, desconto, preço e comissão para **Shopee** e **KaBuM!** (com botão *Rodar agora*).
5. **Watchlist**: monitore quedas de preço por **preço-alvo (R$)** ou **% de queda** com alerta automático prioritário (disponível para Shopee e KaBuM!).
6. **Plataformas**: formulários seguros (credenciais cifradas com AES-256-GCM), botão **Testar** por loja e extrator de `matt_word`/`matt_tool` via link `meli.la` de exemplo.
7. **WhatsApp**: pareamento por **QR Code ao vivo**, controle de limite diário e modo **Warmup** (`50 msg/dia`).
8. **Template & IA**: editor de placeholders (`{hook}`, `{titulo}`, `{ai_copy}`, `{badge}`, `{preco}`, `{preco_original}`, `{desconto}`, `{cupom}`, `{loja}`, `{link}`, `{disclosure}`) com **preview ao vivo** idêntico ao disparo e configuração de tom do Gemini.
9. **Configurações**: timezone, *Quiet Hours*, modo pausa, deduplicação, cooldown de reenvio, auto-aprovação por score, limite diário do Mercado Livre, toggle do encurtador `/r/:code` e números autorizados para comandos via DM.

---

## 💬 Comandos via WhatsApp (DM & Self-Chat)

Envie mensagens diretamente no **chat consigo mesmo** ou a partir de qualquer número cadastrado em `ownerNumbers`:

| Comando | Ação |
| :--- | :--- |
| *Colar qualquer URL* | Resolve o produto, gera seu link de afiliado, salva a oferta e devolve o preview pronto |
| `!postar` | Aprova a última oferta convertida com **prioridade 100** para sair no próximo slot |
| `!status` | Exibe se o workspace está ativo/pausado, status do WhatsApp, fila e envios do dia |
| `!pausar` / `!retomar` | Pausa ou retoma os envios automáticos do workspace na hora |
| `!ajuda` | Lista todos os comandos disponíveis |

---

## 🧱 Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **Backend** | Node.js 22, TypeScript, Fastify 5, Zod 4, Prisma 6, Pino, Argon2, Bottleneck, Cheerio, Luxon |
| **Filas & Cache** | Redis 7 + BullMQ 5 |
| **Mensageria & IA** | `@whiskeysockets/baileys` 7.1, `grammy`, `telegram` (GramJS), `@google/genai` |
| **Frontend** | React 18, Vite 5, Tailwind CSS 3.4, TanStack Query 5, React Router 6, Recharts, Lucide |
| **Empacotamento** | Docker multi-stage (`node:22-bookworm-slim`), `tsup` + `vite build` |

---

## 🚀 Deploy em Produção no EasyPanel (VPS / Docker)

### 1. Crie os bancos de dados no EasyPanel
No mesmo projeto do EasyPanel, crie dois serviços:
1. **PostgreSQL 16** (copie a URL interna, ex: `postgresql://postgres:SENHA@postgres:5432/afiliadohub`).
2. **Redis 7** (copie a URL interna, ex: `redis://redis:6379` ou com senha).

### 2. Crie o serviço da Aplicação
1. Adicione um serviço **App** conectado ao seu repositório GitHub (`main` ou `v2`).
2. Em **Build**, escolha **Dockerfile** (`./Dockerfile`) na porta **`3000`**.
3. Em **Storage / Volumes**, monte obrigatoriamente um volume persistente em **`/data`** (onde ficam salvas as sessões do WhatsApp entre deploys e reinicializações).

### 3. Gere as chaves de segurança
Rode no terminal (Node.js):

```bash
node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64'))"
```

### 4. Variáveis de Ambiente no EasyPanel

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

### 5. Domínio, Healthcheck e Primeiros Passos
1. Configure seu domínio com HTTPS na porta `3000` (WebSocket `/ws` funciona nativamente).
2. Faça o **Deploy**: o container executa `npx prisma migrate deploy` automaticamente na subida e inicia o servidor.
3. Verifique `https://seu-dominio.com/healthz` → esperado `{"status":"ok","db":"ok","redis":"ok"}`.
4. Faça login no painel, crie seu primeiro **Workspace**, escaneie o **QR Code** (com **Warmup** ligado se o número for novo) e configure suas credenciais na aba **Plataformas**:
   - **Shopee**: `App ID` + `Secret` da Open API.
   - **KaBuM! / AWIN**: `Publisher ID` (+ `AWIN API Token` para `tidd.ly` e importação de comissões).
   - **Mercado Livre**: gere um link oficial `meli.la` no Link Builder do ML, cole no campo indicado para extrair `matt_word` e `matt_tool`, e depois teste um link convertido em aba anônima conferindo o clique no painel no dia seguinte.

---

## 💻 Desenvolvimento Local

```bash
# 1. Subir PostgreSQL 16 e Redis 7
docker compose -f docker-compose.dev.yml up -d

# 2. Copiar .env.example para .env e preencher SESSION_SECRET + ENCRYPTION_KEY
cp .env.example .env

# 3. Instalar dependências, gerar Prisma Client e aplicar migrations
npm install
npm run prisma:generate
npm run prisma:migrate:deploy

# 4. Rodar backend e frontend em desenvolvimento
npm run dev
npm run dev:web
```

Scripts úteis do monorepo:

```bash
npm run typecheck             # Typecheck em @ahub/shared, @ahub/server e @ahub/web
npm test                      # Suite completa de testes unitários (Vitest)
npm run build                 # Build de produção (tsup + vite)
npm run smoke -w apps/server  # Smoke test leve no catálogo público da KaBuM!
```

---

## 🛡️ Escudo Anti-Ban (Mercado Livre & WhatsApp)

### Proteções Nativas do Motor
- **Zero busca/scraping de listagens no Mercado Livre**: busca automática e Watchlist periódica são bloqueadas para ML; ofertas do ML entram apenas pelo Conversor, Espelhamento ou cadastro manual.
- **1 requisição por produto com parada imediata**: rate limit global (`1 req / 4s`, concorrência `1`), cache de 6h no Redis e parada imediata sem retry em respostas `403` ou captcha.
- **Links ML 100% transparentes**: links do Mercado Livre **nunca** passam pelo encurtador `/r/:code` — o domínio original com `matt_word`/`matt_tool` é sempre preservado.
- **`#publi` obrigatório no ML**: divulgação forçada em todo disparo do Mercado Livre, mesmo se desabilitada no workspace.
- **Teto diário ML**: limite configurável `mlMaxPostsPerDay` (padrão `40`/dia por workspace).
- **Anti-ban WhatsApp**: simulação de digitação (`composing` 2–4s), espaçamento aleatório de `6–20s` entre envios, teto horário de `60 msg/h`, teto diário configurável (`50 msg/dia` em modo `warmup`) e pausa automática de 30 minutos em caso de `rate-overlimit`/429.
- **Espelhamento somente-leitura**: o bot nunca responde, reage ou marca leitura nos grupos monitorados como fonte.

### Boas Práticas Operacionais
1. **Poste apenas em grupos próprios** onde você é administrador e os membros entraram voluntariamente para receber ofertas.
2. **Ative o modo `Warmup`** durante os primeiros 7–14 dias em chips novos.
3. **Mantenha o `Quiet Hours`** ativo (`23:00`–`08:00`) para evitar envios de madrugada.
4. **Valide o rastreamento ML** em aba anônima antes de escalar o volume.
5. **Nunca clique nos próprios links** para compras pessoais.
