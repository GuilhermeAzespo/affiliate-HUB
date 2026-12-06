import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Bot,
  Boxes,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Send,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { api, type AuthUser } from '../lib/api.js';
import { useLiveEvents } from '../lib/ws.js';

interface LayoutProps {
  user: AuthUser;
  children: ReactNode;
}

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/workspaces', label: 'Workspaces', icon: Boxes, end: false },
  { to: '/convert', label: 'Conversor de Links', icon: Link2, end: false },
  { to: '/telegram', label: 'Telegram', icon: Send, end: false },
];

export function Layout({ user, children }: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useLiveEvents(true);

  async function handleLogout() {
    await api.auth.logout().catch(() => {});
    queryClient.clear();
    navigate('/login');
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="mb-8 flex items-center gap-3 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600/20 text-violet-400 ring-1 ring-violet-500/30">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-zinc-100">Afiliado HUB</div>
            <div className="text-[11px] font-medium text-violet-400">v2.0 · Motor BullMQ</div>
          </div>
        </div>

        <nav className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-violet-600/15 text-violet-300 ring-1 ring-inset ring-violet-500/30'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100',
                  )
                }
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-800/80 pt-4">
        <div className="mb-3 truncate px-2 text-xs text-zinc-400">{user.email}</div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          <span>Sair</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 lg:flex">
      {/* Sidebar desktop */}
      <aside className="hidden w-64 shrink-0 border-r border-zinc-800/80 bg-zinc-950 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Topbar mobile */}
      <header className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950 px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <Bot className="h-5 w-5 text-violet-400" />
          <span className="text-sm font-bold">Afiliado HUB v2</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64 border-r border-zinc-800 bg-zinc-950">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main content */}
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
