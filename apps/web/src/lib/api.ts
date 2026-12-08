import type {
  ChannelFilters,
  ChannelSchedule,
  ChannelType,
  OfferOrigin,
  OfferStatus,
  Platform,
  RewriteMode,
  SourceFilters,
  SourceType,
  WorkspaceSettings,
} from '@ahub/shared';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers,
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      (json && typeof json.error === 'string' && json.error) ||
      (json && typeof json.message === 'string' && json.message) ||
      `Erro HTTP ${res.status}`;
    throw new ApiError(res.status, errMsg);
  }

  return (json as T) ?? ({} as T);
}

export interface AuthUser {
  id?: string;
  userId?: string;
  email: string;
}

export interface PlatformSummary {
  id: string;
  platform: Platform;
  enabled: boolean;
  config?: Record<string, unknown>;
  hasCredentials?: boolean;
  lastCheckAt: string | null;
  lastError: string | null;
}

export interface MlApiStatus {
  connected: boolean;
  userId?: string;
  nickname?: string;
  connectedAt?: string;
  lastError?: string | null;
  hasApp: boolean;
  clientId: string | null;
  redirectUri: string | null;
  defaultRedirectUri: string | null;
}

export interface WorkspaceItem {
  id: string;
  name: string;
  slug: string;
  color: string;
  settings: WorkspaceSettings;
  createdAt: string;
  updatedAt: string;
  waStatus: 'disconnected' | 'connecting' | 'qr' | 'connected';
  pendingCount: number;
  approvedCount: number;
  sentToday: number;
  platforms: PlatformSummary[];
  waSession?: {
    phone: string | null;
    warmup: boolean;
    dailySendCap: number;
  } | null;
  _count?: {
    channels: number;
    searchRules: number;
  };
}

export interface SearchRuleItem {
  id: string;
  workspaceId: string;
  platform: Platform;
  name: string;
  keywords: string[];
  minDiscount: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  minRating: number | null;
  minSales: number | null;
  minCommission: number | null;
  sort: string | null;
  intervalMinutes: number;
  priority: number;
  enabled: boolean;
  lastRunAt: string | null;
}

export interface WaStatusResponse {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected';
  qr: string | null;
  qrDataUrl: string | null;
  phone: string | null;
  dailySendCap: number;
  warmup: boolean;
  lastConnectedAt: string | null;
}

export interface WaGroupInfo {
  jid: string;
  name: string;
  participantCount: number;
  isAdmin: boolean;
}

export interface ChannelItem {
  id: string;
  workspaceId: string;
  type: ChannelType;
  externalId: string;
  name: string;
  active: boolean;
  schedule: ChannelSchedule;
  filters: ChannelFilters;
  createdAt: string;
}

export interface ProductItem {
  id: string;
  platform: Platform;
  externalId: string;
  title: string;
  imageUrl: string | null;
  canonicalUrl: string;
  category: string | null;
  rating: number | null;
  sales: number | null;
  lastPrice: number | null;
  lastSeenAt: string;
}

export interface OfferDispatchSummary {
  id: string;
  channelId: string;
  status: string;
  sentAt: string | null;
  error: string | null;
}

export interface OfferItem {
  id: string;
  workspaceId: string;
  productId: string;
  origin: OfferOrigin;
  status: OfferStatus;
  priority: number;
  price: number;
  originalPrice: number | null;
  platformDiscount: number | null;
  realDiscount: number | null;
  dealScore: number;
  dealFlags: string[];
  baseUrl: string;
  coupon: string | null;
  copy: string | null;
  createdAt: string;
  updatedAt: string;
  product: ProductItem;
  searchRule?: { id: string; name: string; priority: number } | null;
  dispatches: OfferDispatchSummary[];
}

export interface OffersPageResponse {
  items: OfferItem[];
  total: number;
  page: number;
  limit: number;
}

export interface StatsResponse {
  workspacesCount: number;
  sentToday: number;
  queuedDispatches: number;
  offersByStatus: Record<string, number>;
  sentLast7dByPlatform: Record<string, number>;
  sentLast7dByChannel: Array<{ channelId: string; name: string; count: number }>;
}

export interface ProductDetailResponse extends ProductItem {
  snapshots: Array<{
    id: string;
    price: number;
    originalPrice: number | null;
    source: string;
    capturedAt: string;
  }>;
  history30d: {
    min: number;
    median: number;
    max: number;
    count: number;
  };
}

export interface ConvertResponse {
  product: ProductItem;
  offer: OfferItem;
  affiliateUrl: string;
  preview: string;
}

export interface SourceItem {
  id: string;
  workspaceId: string;
  type: SourceType;
  externalId: string;
  name: string;
  active: boolean;
  autoApprove: boolean;
  rewriteMode: RewriteMode;
  filters: SourceFilters;
  createdAt: string;
}

export interface TelegramStatusResponse {
  bot: {
    configured: boolean;
    username: string | null;
    firstName: string | null;
    source: 'db' | 'env' | null;
  };
  user: {
    connected: boolean;
    phone: string | null;
    pendingStep: 'code' | '2fa' | null;
    hasEnvCredentials: boolean;
  };
}

export interface TelegramDialogItem {
  id: string;
  title: string;
  username: string | null;
  isChannel: boolean;
}

export interface AnalyticsResponse {
  days: number;
  kpis: {
    sentToday: number;
    totalDispatches: number;
    totalClicks: number;
    totalCommissions: number;
    activeWatchlist: number;
  };
  dailySeries: Array<{
    date: string;
    dispatches: number;
    clicks: number;
    commissions: number;
  }>;
  byChannel: Array<{
    channelId: string;
    name: string;
    dispatches: number;
    clicks: number;
    commissions: number;
  }>;
  byPlatform: Array<{
    platform: string;
    dispatches: number;
    clicks: number;
    commissions: number;
  }>;
  topProducts: Array<{
    productId: string;
    title: string;
    platform: string;
    imageUrl: string | null;
    dispatches: number;
    clicks: number;
  }>;
}

export interface CommissionItem {
  id: string;
  platform: Platform;
  externalId: string;
  amount: number;
  status: string;
  subId: string | null;
  orderedAt: string;
}

export interface WatchlistItemDto {
  id: string;
  workspaceId: string;
  productId: string;
  targetPrice: number | null;
  dropPercent: number | null;
  autoApprove: boolean;
  active: boolean;
  baselinePrice: number;
  lastCheckedAt: string | null;
  lastTriggeredAt: string | null;
  product: ProductItem;
}

export const api = {
  auth: {
    login: (email: string, password: string) =>
      request<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    me: () => request<{ user: AuthUser }>('/api/auth/me'),
  },

  stats: {
    get: () => request<StatsResponse>('/api/stats'),
  },

  convert: (body: {
    workspaceId: string;
    url: string;
    coupon?: string | null;
    approve?: boolean;
    title?: string | null;
    price?: number | null;
    originalPrice?: number | null;
    imageUrl?: string | null;
  }) =>
    request<ConvertResponse>('/api/convert', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  products: {
    get: (id: string) => request<ProductDetailResponse>(`/api/products/${id}`),
  },

  workspaces: {
    list: () => request<WorkspaceItem[]>('/api/workspaces'),
    get: (id: string) => request<WorkspaceItem>(`/api/workspaces/${id}`),
    create: (body: {
      name: string;
      color?: string;
      preset?: 'blank' | 'tech' | 'casa' | 'natal';
      copyPlatformsFromWorkspaceId?: string;
    }) =>
      request<WorkspaceItem>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      id: string,
      body: { name?: string; color?: string; settings?: Partial<WorkspaceSettings> },
    ) =>
      request<WorkspaceItem>(`/api/workspaces/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    delete: (id: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${id}`, { method: 'DELETE' }),
  },

  platforms: {
    list: (workspaceId: string) =>
      request<PlatformSummary[]>(`/api/workspaces/${workspaceId}/platforms`),
    upsert: (
      workspaceId: string,
      platform: Platform,
      body: {
        enabled?: boolean;
        config?: Record<string, unknown>;
        credentials?: Record<string, unknown>;
      },
    ) =>
      request<PlatformSummary>(`/api/workspaces/${workspaceId}/platforms/${platform}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    test: (workspaceId: string, platform: Platform) =>
      request<{ ok: boolean; message: string }>(
        `/api/workspaces/${workspaceId}/platforms/${platform}/test`,
        { method: 'POST' },
      ),
    mlSampleLink: (workspaceId: string, sampleLink: string) =>
      request<{ mattWord: string; mattTool: string; expandedUrl: string }>(
        `/api/workspaces/${workspaceId}/platforms/mercadolivre/sample-link`,
        {
          method: 'POST',
          body: JSON.stringify({ sampleLink }),
        },
      ),
    mlApiStatus: (workspaceId: string) =>
      request<MlApiStatus>(`/api/workspaces/${workspaceId}/platforms/mercadolivre/api`),
    mlOAuthStart: (workspaceId: string) =>
      request<{ url: string; redirectUri: string }>(
        `/api/workspaces/${workspaceId}/platforms/mercadolivre/oauth/start`,
        { method: 'POST' },
      ),
    mlOAuthComplete: (workspaceId: string, redirectUrl: string) =>
      request<{ ok: boolean; nickname: string }>(
        `/api/workspaces/${workspaceId}/platforms/mercadolivre/oauth/complete`,
        { method: 'POST', body: JSON.stringify({ redirectUrl }) },
      ),
    mlOAuthDisconnect: (workspaceId: string) =>
      request<{ ok: boolean }>(
        `/api/workspaces/${workspaceId}/platforms/mercadolivre/oauth/disconnect`,
        { method: 'POST' },
      ),
    copyFrom: (workspaceId: string, sourceWorkspaceId: string) =>
      request<{ ok: boolean; copied: number }>(
        `/api/workspaces/${workspaceId}/platforms/copy-from`,
        {
          method: 'POST',
          body: JSON.stringify({ sourceWorkspaceId }),
        },
      ),
  },

  searchRules: {
    list: (workspaceId: string) =>
      request<SearchRuleItem[]>(`/api/workspaces/${workspaceId}/search-rules`),
    create: (
      workspaceId: string,
      body: Omit<SearchRuleItem, 'id' | 'workspaceId' | 'lastRunAt'>,
    ) =>
      request<SearchRuleItem>(`/api/workspaces/${workspaceId}/search-rules`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      workspaceId: string,
      rid: string,
      body: Partial<Omit<SearchRuleItem, 'id' | 'workspaceId' | 'lastRunAt'>>,
    ) =>
      request<SearchRuleItem>(`/api/workspaces/${workspaceId}/search-rules/${rid}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    delete: (workspaceId: string, rid: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/search-rules/${rid}`, {
        method: 'DELETE',
      }),
    run: (workspaceId: string, rid: string) =>
      request<{ ok: boolean; queued: boolean }>(
        `/api/workspaces/${workspaceId}/search-rules/${rid}/run`,
        { method: 'POST' },
      ),
    applyPreset: (workspaceId: string, preset: 'tech' | 'casa' | 'natal') =>
      request<{ ok: boolean; created: number }>(
        `/api/workspaces/${workspaceId}/search-rules/apply-preset`,
        {
          method: 'POST',
          body: JSON.stringify({ preset }),
        },
      ),
    prioritizeOffers: (workspaceId: string, rid: string, priority?: number) =>
      request<{ ok: boolean; updated: number; priority: number }>(
        `/api/workspaces/${workspaceId}/search-rules/${rid}/prioritize-offers`,
        {
          method: 'POST',
          body: JSON.stringify(priority != null ? { priority } : {}),
        },
      ),
  },

  wa: {
    status: (workspaceId: string) =>
      request<WaStatusResponse>(`/api/workspaces/${workspaceId}/wa/status`),
    connect: (workspaceId: string) =>
      request<{ status: string }>(`/api/workspaces/${workspaceId}/wa/connect`, {
        method: 'POST',
      }),
    disconnect: (workspaceId: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/wa/disconnect`, {
        method: 'POST',
      }),
    updateSettings: (
      workspaceId: string,
      body: { dailySendCap?: number; warmup?: boolean },
    ) =>
      request<WaStatusResponse>(`/api/workspaces/${workspaceId}/wa/settings`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    groups: (workspaceId: string) =>
      request<WaGroupInfo[]>(`/api/workspaces/${workspaceId}/wa/groups`),
  },

  channels: {
    list: (workspaceId: string) =>
      request<ChannelItem[]>(`/api/workspaces/${workspaceId}/channels`),
    create: (
      workspaceId: string,
      body: {
        type?: ChannelType;
        externalId: string;
        name: string;
        active?: boolean;
        schedule?: Partial<ChannelSchedule>;
        filters?: Partial<ChannelFilters>;
      },
    ) =>
      request<ChannelItem>(`/api/workspaces/${workspaceId}/channels`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      workspaceId: string,
      cid: string,
      body: {
        name?: string;
        active?: boolean;
        schedule?: Partial<ChannelSchedule>;
        filters?: Partial<ChannelFilters>;
      },
    ) =>
      request<ChannelItem>(`/api/workspaces/${workspaceId}/channels/${cid}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    delete: (workspaceId: string, cid: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/channels/${cid}`, {
        method: 'DELETE',
      }),
    test: (workspaceId: string, cid: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/channels/${cid}/test`, {
        method: 'POST',
      }),
  },

  offers: {
    list: (
      workspaceId: string,
      params: {
        status?: OfferStatus | '';
        platform?: Platform | '';
        minScore?: number;
        searchRuleId?: string;
        search?: string;
        page?: number;
        limit?: number;
      } = {},
    ) => {
      const qs = new URLSearchParams();
      if (params.status) qs.set('status', params.status);
      if (params.platform) qs.set('platform', params.platform);
      if (params.minScore != null && params.minScore > 0) {
        qs.set('minScore', String(params.minScore));
      }
      if (params.searchRuleId) qs.set('searchRuleId', params.searchRuleId);
      if (params.search) qs.set('search', params.search);
      if (params.page) qs.set('page', String(params.page));
      if (params.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<OffersPageResponse>(`/api/workspaces/${workspaceId}/offers${suffix}`);
    },
    update: (
      workspaceId: string,
      oid: string,
      body: {
        status?: OfferStatus;
        copy?: string | null;
        coupon?: string | null;
        priority?: number;
        price?: number;
        originalPrice?: number | null;
        title?: string;
        imageUrl?: string | null;
      },
    ) =>
      request<OfferItem>(`/api/workspaces/${workspaceId}/offers/${oid}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    sendNow: (workspaceId: string, oid: string, channelIds?: string[]) =>
      request<{ ok: boolean; queued: number }>(
        `/api/workspaces/${workspaceId}/offers/${oid}/send-now`,
        {
          method: 'POST',
          body: JSON.stringify(channelIds ? { channelIds } : {}),
        },
      ),
    bulk: (
      workspaceId: string,
      body: {
        action: 'approve' | 'reject' | 'prioritize';
        priority?: number;
        ids?: string[];
        allMatching?: boolean;
        filters?: {
          status?: OfferStatus | '';
          platform?: Platform | '';
          minScore?: number;
          searchRuleId?: string;
          search?: string;
        };
      },
    ) => {
      const cleanFilters = body.filters
        ? {
            ...(body.filters.status ? { status: body.filters.status } : {}),
            ...(body.filters.platform ? { platform: body.filters.platform } : {}),
            ...(body.filters.minScore != null && body.filters.minScore > 0
              ? { minScore: body.filters.minScore }
              : {}),
            ...(body.filters.searchRuleId ? { searchRuleId: body.filters.searchRuleId } : {}),
            ...(body.filters.search?.trim() ? { search: body.filters.search.trim() } : {}),
          }
        : undefined;

      return request<{ ok: boolean; count: number }>(
        `/api/workspaces/${workspaceId}/offers/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({
            action: body.action,
            ...(body.priority != null ? { priority: body.priority } : {}),
            ...(body.ids ? { ids: body.ids } : {}),
            ...(body.allMatching ? { allMatching: true } : {}),
            ...(cleanFilters && Object.keys(cleanFilters).length > 0
              ? { filters: cleanFilters }
              : {}),
          }),
        },
      );
    },
    generateCopy: (workspaceId: string, oid: string) =>
      request<{ hook: string; copy: string }>(
        `/api/workspaces/${workspaceId}/offers/${oid}/generate-copy`,
        { method: 'POST' },
      ),
  },

  sources: {
    list: (workspaceId: string) =>
      request<SourceItem[]>(`/api/workspaces/${workspaceId}/sources`),
    create: (
      workspaceId: string,
      body: {
        type: SourceType;
        externalId: string;
        name: string;
        active?: boolean;
        autoApprove?: boolean;
        rewriteMode?: RewriteMode;
        filters?: Partial<SourceFilters>;
      },
    ) =>
      request<SourceItem>(`/api/workspaces/${workspaceId}/sources`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      workspaceId: string,
      sid: string,
      body: {
        name?: string;
        active?: boolean;
        autoApprove?: boolean;
        rewriteMode?: RewriteMode;
        filters?: Partial<SourceFilters>;
      },
    ) =>
      request<SourceItem>(`/api/workspaces/${workspaceId}/sources/${sid}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    delete: (workspaceId: string, sid: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/sources/${sid}`, {
        method: 'DELETE',
      }),
  },

  telegram: {
    status: () => request<TelegramStatusResponse>('/api/telegram/status'),
    saveBot: (token: string) =>
      request<TelegramStatusResponse['bot']>('/api/telegram/bot', {
        method: 'PUT',
        body: JSON.stringify({ token }),
      }),
    deleteBot: () => request<{ ok: boolean }>('/api/telegram/bot', { method: 'DELETE' }),
    startLogin: (body: { apiId?: number; apiHash?: string; phone: string }) =>
      request<{ status: string }>('/api/telegram/user/start-login', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    confirmCode: (body: { code?: string; password?: string }) =>
      request<{ status: 'connected' | '2fa_required'; phone?: string }>(
        '/api/telegram/user/confirm-code',
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      ),
    disconnect: () =>
      request<{ ok: boolean }>('/api/telegram/user/disconnect', { method: 'POST' }),
    dialogs: () => request<TelegramDialogItem[]>('/api/telegram/user/dialogs'),
  },

  analytics: {
    get: (days: number) => request<AnalyticsResponse>(`/api/analytics?days=${days}`),
  },

  commissions: {
    list: () => request<CommissionItem[]>('/api/commissions'),
    sync: () => request<{ ok: boolean; queued: boolean }>('/api/commissions/sync', { method: 'POST' }),
  },

  watchlist: {
    list: (workspaceId: string) =>
      request<WatchlistItemDto[]>(`/api/workspaces/${workspaceId}/watchlist`),
    create: (
      workspaceId: string,
      body: {
        url: string;
        targetPrice?: number | null;
        dropPercent?: number | null;
        autoApprove?: boolean;
      },
    ) =>
      request<WatchlistItemDto>(`/api/workspaces/${workspaceId}/watchlist`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    update: (
      workspaceId: string,
      wid: string,
      body: {
        active?: boolean;
        targetPrice?: number | null;
        dropPercent?: number | null;
        autoApprove?: boolean;
      },
    ) =>
      request<WatchlistItemDto>(`/api/workspaces/${workspaceId}/watchlist/${wid}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    delete: (workspaceId: string, wid: string) =>
      request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/watchlist/${wid}`, {
        method: 'DELETE',
      }),
  },

  backup: {
    export: () => request<Record<string, unknown>>('/api/backup/export'),
    import: (snapshot: unknown) =>
      request<{ ok: boolean; workspacesRestored: number }>('/api/backup/import', {
        method: 'POST',
        body: JSON.stringify(snapshot),
      }),
  },
};
