import { z } from 'zod';

export const PLATFORMS = [
  'mercadolivre',
  'shopee',
  'kabum',
  'amazon',
  'magalu',
  'aliexpress',
] as const;
export const PlatformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof PlatformSchema>;

export const OFFER_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'sent',
  'expired',
  'failed',
] as const;
export const OfferStatusSchema = z.enum(OFFER_STATUSES);
export type OfferStatus = z.infer<typeof OfferStatusSchema>;

export const OFFER_ORIGINS = ['search', 'mirror', 'converter', 'manual'] as const;
export const OfferOriginSchema = z.enum(OFFER_ORIGINS);
export type OfferOrigin = z.infer<typeof OfferOriginSchema>;

export const CHANNEL_TYPES = ['whatsapp_group', 'telegram_chat'] as const;
export const ChannelTypeSchema = z.enum(CHANNEL_TYPES);
export type ChannelType = z.infer<typeof ChannelTypeSchema>;

export const SOURCE_TYPES = ['whatsapp_group', 'telegram_channel'] as const;
export const SourceTypeSchema = z.enum(SOURCE_TYPES);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const DISPATCH_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
export const DispatchStatusSchema = z.enum(DISPATCH_STATUSES);
export type DispatchStatus = z.infer<typeof DispatchStatusSchema>;

export const DEFAULT_OFFER_TEMPLATE = `{hook}

*{titulo}*
{ai_copy}
{badge}
~De {preco_original}~
💰 *Por {preco}* {desconto}
🎟️ Cupom: *{cupom}*
🛒 {loja}
👉 {link}

{disclosure}`;

const TimeHHmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato esperado HH:mm');

export const QuietHoursSchema = z.object({
  start: TimeHHmmSchema.default('23:00'),
  end: TimeHHmmSchema.default('08:00'),
});

export const DisclosureSchema = z.object({
  enabled: z.boolean().default(true),
  text: z.string().max(120).default('#publi'),
});

export const AiSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  tone: z.enum(['animado', 'direto', 'tecnico', 'economico']).default('animado'),
});

export const WorkspaceSettingsSchema = z.object({
  timezone: z.string().min(1).default('America/Sao_Paulo'),
  quietHours: QuietHoursSchema.prefault({}),
  paused: z.boolean().default(false),
  disclosure: DisclosureSchema.prefault({}),
  dedupeHours: z.number().int().min(1).max(720).default(24),
  resendAfterDays: z.number().int().min(1).max(365).default(7),
  autoApproveAll: z.boolean().default(false),
  autoApproveSearch: z.boolean().default(false),
  minDealScoreAutoApprove: z.number().int().min(0).max(100).default(60),
  ownerNumbers: z
    .array(z.string().regex(/^\d{8,15}$/, 'Apenas dígitos E.164 (ex: 5511999999999)'))
    .default([]),
  template: z.string().min(1).max(4000).default(DEFAULT_OFFER_TEMPLATE),
  ai: AiSettingsSchema.prefault({}),
  mlMaxPostsPerDay: z.number().int().min(1).max(200).default(40),
  useShortener: z.boolean().default(false),
});
export type WorkspaceSettings = z.infer<typeof WorkspaceSettingsSchema>;

export const ScheduleWindowSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)).min(1),
  start: TimeHHmmSchema,
  end: TimeHHmmSchema,
});
export type ScheduleWindow = z.infer<typeof ScheduleWindowSchema>;

export const ChannelScheduleSchema = z.object({
  windows: z
    .array(ScheduleWindowSchema)
    .default([{ days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '22:00' }]),
  minIntervalMinutes: z.number().int().min(1).max(1440).default(20),
  jitterMinutes: z.number().int().min(0).max(120).default(5),
  maxPerDay: z.number().int().min(1).max(500).default(30),
  platforms: z.array(PlatformSchema).default([]),
  minDealScore: z.number().int().min(0).max(100).default(0),
  minDiscount: z.number().int().min(0).max(100).default(0),
});
export type ChannelSchedule = z.infer<typeof ChannelScheduleSchema>;

export const ChannelFiltersSchema = z.object({
  includeKeywords: z.array(z.string()).default([]),
  excludeKeywords: z.array(z.string()).default([]),
  minPrice: z.number().min(0).optional(),
  maxPrice: z.number().min(0).optional(),
});
export type ChannelFilters = z.infer<typeof ChannelFiltersSchema>;

export const SourceFiltersSchema = z.object({
  includeKeywords: z.array(z.string()).default([]),
  excludeKeywords: z.array(z.string()).default([]),
  platforms: z.array(PlatformSchema).default([]),
  unsupportedLinks: z.enum(['drop_message', 'remove_link']).default('drop_message'),
});
export type SourceFilters = z.infer<typeof SourceFiltersSchema>;

export const RewriteModeSchema = z.enum(['keep_text', 'template', 'ai']);
export type RewriteMode = z.infer<typeof RewriteModeSchema>;
