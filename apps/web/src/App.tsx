import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.js';
import { Button } from './components/ui/Button.js';
import { Card } from './components/ui/Card.js';
import { ToastProvider } from './components/ui/Toast.js';
import { api, ApiError } from './lib/api.js';
import { ConverterPage } from './pages/ConverterPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { ProductPage } from './pages/ProductPage.js';
import { TelegramPage } from './pages/TelegramPage.js';
import { WorkspaceDetailPage } from './pages/WorkspaceDetailPage.js';
import { WorkspacesPage } from './pages/WorkspacesPage.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status === 401) && failureCount < 5,
      retryDelay: (attempt) => Math.min(1500 * (attempt + 1), 5000),
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoutes() {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['auth-me'],
    queryFn: api.auth.me,
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Verificando sessão...
      </div>
    );
  }

  if (error) {
    if (error instanceof ApiError && error.status === 401) {
      return <Navigate to="/login" replace />;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
        <Card className="w-full max-w-md space-y-4 p-6 text-center">
          <h2 className="text-lg font-semibold text-zinc-100">
            Servidor reiniciando ou atualizando...
          </h2>
          <p className="text-sm text-zinc-400">
            Sua sessão continua salva, mas o backend ainda está subindo ({error instanceof Error ? error.message : 'erro temporário'}).
          </p>
          <div className="flex justify-center">
            <Button onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              <span>{isFetching ? 'Reconectando...' : 'Reconectar agora'}</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!data?.user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Layout user={data.user}>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/workspaces" element={<WorkspacesPage />} />
        <Route path="/workspaces/:id" element={<WorkspaceDetailPage />} />
        <Route path="/convert" element={<ConverterPage />} />
        <Route path="/telegram" element={<TelegramPage />} />
        <Route path="/products/:id" element={<ProductPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
