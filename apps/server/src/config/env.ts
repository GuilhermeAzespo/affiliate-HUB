import { z } from 'zod';

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatório'),
  REDIS_URL: z.string().min(1, 'REDIS_URL é obrigatório'),
  DATA_DIR: z.string().min(1).default('./data'),

  ADMIN_EMAIL: z.string().email('ADMIN_EMAIL inválido'),
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD deve ter pelo menos 8 caracteres'),

  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET deve ter pelo menos 32 caracteres'),
  ENCRYPTION_KEY: z
    .string()
    .min(1, 'ENCRYPTION_KEY é obrigatório')
    .refine(
      (val) => {
        try {
          return Buffer.from(val, 'base64').length === 32;
        } catch {
          return false;
        }
      },
      'ENCRYPTION_KEY deve ser uma string base64 representando exatamente 32 bytes (256 bits)',
    ),

  GEMINI_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),

  TELEGRAM_BOT_TOKEN: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  TELEGRAM_API_ID: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().optional(),
  ),
  TELEGRAM_API_HASH: z.preprocess(emptyToUndefined, z.string().min(1).optional()),

  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
});

export type Env = z.infer<typeof EnvSchema>;

let cachedEnv: Env | null = null;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuração de ambiente (.env) inválida:\n${issues}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getEnv(): Env {
  if (!cachedEnv) {
    return loadEnv();
  }
  return cachedEnv;
}
