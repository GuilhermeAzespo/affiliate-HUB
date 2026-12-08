import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Search,
  Send,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { api, type AuthUser } from '../lib/api.js';
import { useLiveEvents } from '../lib/ws.js';

interface LayoutProps {
  user: AuthUser;
  children: ReactNode;
}

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end: boolean;
}

const navSections: { title: string; items: NavItem[] }[] = [
  {
    title: 'Principal',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/workspaces', label: 'Workspaces', icon: Boxes, end: false },
    ],
  },
  {
    title: 'Ferramentas',
    items: [
      { to: '/convert', label: 'Conversor de Links', icon: Link2, end: false },
      { to: '/telegram', label: 'Telegram', icon: Send, end: false },
    ],
  },
];

const allNavItems = navSections.flatMap((s) => s.items);

function initialsFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters =
    parts.length >= 2 ? `${parts[0]![0]}${parts[1]![0]}` : local.slice(0, 2);
  return letters.toUpperCase() || 'AH';
}

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function Layout({ user, children }: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => window.localStorage.getItem('ahub:sidebar-collapsed') === '1',
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const liveConnected = useLiveEvents(true);

  const { data: workspaces = [] } = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.workspaces.list,
  });

  useEffect(() => {
    window.localStorage.setItem('ahub:sidebar-collapsed', collapsed ? '1' : '0');
  }, [collapsed]);

  async function handleLogout() {
    await api.auth.logout().catch(() => {});
    queryClient.clear();
    navigate('/login');
  }

  const renderSidebar = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col">
      {/* Logo */}
      <div
        className={clsx(
          'relative flex items-center gap-3 px-5 pb-5 pt-6',
          isCollapsed && 'justify-center px-0',
        )}
      >
        <img
          src="/logo-mark.png"
          alt="Afiliado HUB"
          className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-lg shadow-brand-500/20 ring-1 ring-white/20"
        />
        {!isCollapsed && (
          <div className="min-w-0">
            <div className="text-[16px] font-extrabold tracking-tight text-white">
              Afiliado <span className="text-brand-400">HUB</span>
            </div>
            <div className="text-[11px] font-medium text-zinc-400">v2.0 · Motor BullMQ</div>
          </div>
        )}
      </div>

      {/* Navegação */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {navSections.map((section) => (
          <div key={section.title}>
            {!isCollapsed && (
              <div className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">
                {section.title}
              </div>
            )}
            <div className="space-y-1">
              {section.items.map((item) => (
                <SidebarLink
                  key={item.to}
                  item={item}
                  collapsed={isCollapsed}
                  onNavigate={() => setMobileOpen(false)}
                />
              ))}
            </div>
          </div>
        ))}

        {!isCollapsed && workspaces.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between px-3">
              <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">
                Seus workspaces
              </span>
              <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">
                {workspaces.length}
              </span>
            </div>
            <div className="space-y-0.5">
              {workspaces.map((ws) => (
                <NavLink
                  key={ws.id}
                  to={`/workspaces/${ws.id}`}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors',
                      isActive
                        ? 'bg-white/[0.08] text-white'
                        : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white',
                    )
                  }
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/10"
                    style={{ backgroundColor: ws.color }}
                  />
                  <span className="truncate">{ws.name}</span>
                </NavLink>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Rodapé */}
      <div className="border-t border-white/[0.07] p-3">
        {!isCollapsed && (
          <div className="mb-2 flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
            <Avatar email={user.email} size="sm" />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-white">
                {user.email.split('@')[0]}
              </div>
              <div className="truncate text-[11px] text-zinc-400">{user.email}</div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title="Sair"
          className={clsx(
            'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-rose-500/10 hover:text-rose-300',
            isCollapsed && 'justify-center px-0',
          )}
        >
          <LogOut className="h-4 w-4" />
          {!isCollapsed && <span>Sair</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex lg:gap-3 lg:p-3">
      {/* Sidebar desktop */}
      <aside
        className={clsx(
          'theme-dark relative hidden shrink-0 transition-[width] duration-200 lg:block',
          collapsed ? 'w-[76px]' : 'w-64',
        )}
      >
        <div className="glass-navy sticky top-3 h-[calc(100vh-1.5rem)] rounded-2xl">
          {renderSidebar(collapsed)}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          className="absolute -right-3 top-9 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-white text-navy-800 shadow-md ring-1 ring-black/5 transition hover:scale-110"
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" />
          )}
        </button>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="theme-dark glass-navy w-72 rounded-r-2xl">{renderSidebar(false)}</div>
          <div className="flex-1 bg-navy-950/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-3 p-3 lg:p-0">
        <Topbar
          user={user}
          liveConnected={liveConnected}
          workspaces={workspaces}
          onOpenMenu={() => setMobileOpen(true)}
        />

        {/* Conteúdo (tema claro) */}
        <main className="min-w-0 flex-1 rounded-2xl bg-zinc-950 p-4 text-zinc-100 shadow-[0_10px_40px_-12px_rgb(0_0_0/0.5)] ring-1 ring-white/10 sm:p-6 lg:rounded-3xl lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}

function SidebarLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        clsx(
          'group relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-semibold transition-all',
          collapsed && 'justify-center px-0',
          isActive
            ? 'bg-gradient-to-r from-brand-500/25 to-brand-500/5 text-white ring-1 ring-inset ring-brand-400/30'
            : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-brand-400 shadow-[0_0_12px] shadow-brand-400" />
          )}
          <span
            className={clsx(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
              isActive
                ? 'bg-brand-500/30 text-brand-200'
                : 'bg-white/[0.05] text-zinc-400 group-hover:text-brand-300',
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
          {!collapsed && <span className="truncate">{item.label}</span>}
        </>
      )}
    </NavLink>
  );
}

function Avatar({ email, size = 'md' }: { email: string; size?: 'sm' | 'md' }) {
  return (
    <div
      className={clsx(
        'bg-brand-gradient flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-2 ring-white/15',
        size === 'sm' ? 'h-8 w-8 text-[11px]' : 'h-11 w-11 text-sm',
      )}
    >
      {initialsFromEmail(email)}
    </div>
  );
}

function Topbar({
  user,
  liveConnected,
  workspaces,
  onOpenMenu,
}: {
  user: AuthUser;
  liveConnected: boolean;
  workspaces: { id: string; name: string; color: string }[];
  onOpenMenu: () => void;
}) {
  const now = useClock();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pages = allNavItems.map((i) => ({
      key: i.to,
      to: i.to,
      label: i.label,
      hint: 'Página',
      icon: i.icon as LucideIcon | null,
      color: null as string | null,
    }));
    const wss = workspaces.map((w) => ({
      key: w.id,
      to: `/workspaces/${w.id}`,
      label: w.name,
      hint: 'Workspace',
      icon: null as LucideIcon | null,
      color: w.color,
    }));
    const all = [...pages, ...wss];
    return (q ? all.filter((r) => r.label.toLowerCase().includes(q)) : all).slice(0, 8);
  }, [query, workspaces]);

  useEffect(() => setHighlight(0), [query]);

  function go(to: string) {
    navigate(to);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  }

  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const date = now.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
  const weekday = now.toLocaleDateString('pt-BR', { weekday: 'long' });

  return (
    <header className="theme-dark glass-navy relative z-30 flex items-center gap-3 rounded-2xl px-3 py-3 sm:px-4">
      <button
        type="button"
        onClick={onOpenMenu}
        className="rounded-xl p-2 text-zinc-300 hover:bg-white/[0.06] lg:hidden"
        aria-label="Abrir menu"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Busca rápida */}
      <div className="relative min-w-0 flex-1 sm:max-w-xl">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlight((h) => Math.min(h + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
            } else if (e.key === 'Enter' && results[highlight]) {
              go(results[highlight].to);
            } else if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder="Buscar páginas, workspaces..."
          className="h-11 w-full rounded-xl border border-white/[0.08] bg-white/[0.05] pl-10 pr-16 text-sm text-white placeholder:text-zinc-400 transition focus:border-brand-400/50 focus:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 sm:block">
          Ctrl K
        </kbd>

        {open && results.length > 0 && (
          <div className="dropdown-enter absolute left-0 right-0 top-[calc(100%+8px)] overflow-hidden rounded-xl border border-white/10 bg-navy-900 p-1.5 shadow-2xl">
            {results.map((r, idx) => {
              const Icon = r.icon;
              return (
                <button
                  key={r.key}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={() => go(r.to)}
                  className={clsx(
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm',
                    idx === highlight ? 'bg-white/[0.08] text-white' : 'text-zinc-300',
                  )}
                >
                  {Icon ? (
                    <Icon className="h-4 w-4 text-brand-300" />
                  ) : (
                    <span
                      className="mx-[3px] h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: r.color ?? undefined }}
                    />
                  )}
                  <span className="flex-1 truncate">{r.label}</span>
                  <span className="text-[11px] text-zinc-500">{r.hint}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        {/* Status tempo real */}
        <div
          className="hidden h-11 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3.5 md:flex"
          title={liveConnected ? 'Eventos em tempo real conectados' : 'Reconectando ao servidor...'}
        >
          <span className="relative flex h-2.5 w-2.5">
            {liveConnected && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            )}
            <span
              className={clsx(
                'relative inline-flex h-2.5 w-2.5 rounded-full',
                liveConnected ? 'bg-emerald-400' : 'bg-amber-400',
              )}
            />
          </span>
          <div className="leading-tight">
            <div className="text-xs font-bold text-white">
              {liveConnected ? 'Ao vivo' : 'Reconectando'}
            </div>
            <div className="text-[10px] text-zinc-400">Tempo real</div>
          </div>
        </div>

        {/* Relógio */}
        <div className="hidden h-11 flex-col justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] px-3.5 sm:flex">
          <div className="text-base font-bold leading-none tracking-tight text-white tabular-nums">
            {time}
            <sup className="ml-0.5 text-[9px] font-semibold text-zinc-400">{seconds}</sup>
          </div>
          <div className="mt-0.5 text-[10px] capitalize leading-none text-zinc-400">
            {weekday.split('-')[0]} · {date}
          </div>
        </div>

        <div title={user.email}>
          <Avatar email={user.email} />
        </div>
      </div>
    </header>
  );
}
