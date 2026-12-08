import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

export interface WaQrEventData {
  workspaceId: string;
  qr: string;
  qrDataUrl: string | null;
}

export interface LiveEventListeners {
  onQr?: (data: WaQrEventData) => void;
}

/** Conecta no WS de eventos ao vivo. Retorna se a conexão está aberta no momento. */
export function useLiveEvents(enabled: boolean, listeners: LiveEventListeners = {}): boolean {
  const queryClient = useQueryClient();
  const listenersRef = useRef(listeners);
  listenersRef.current = listeners;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      socket = new WebSocket(url);

      socket.onopen = () => {
        attempt = 0;
        if (!cancelled) setConnected(true);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            data: Record<string, unknown>;
          };

          if (msg.type === 'wa:qr') {
            const data = msg.data as unknown as WaQrEventData;
            listenersRef.current.onQr?.(data);
            void queryClient.invalidateQueries({ queryKey: ['wa-status', data.workspaceId] });
          } else if (msg.type === 'wa:status') {
            const wsId = String(msg.data.workspaceId ?? '');
            void queryClient.invalidateQueries({ queryKey: ['wa-status', wsId] });
            void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
          } else if (msg.type === 'offer:new') {
            const wsId = String(msg.data.workspaceId ?? '');
            void queryClient.invalidateQueries({ queryKey: ['offers', wsId] });
            void queryClient.invalidateQueries({ queryKey: ['stats'] });
          } else if (msg.type === 'dispatch:sent') {
            const wsId = String(msg.data.workspaceId ?? '');
            void queryClient.invalidateQueries({ queryKey: ['offers', wsId] });
            void queryClient.invalidateQueries({ queryKey: ['stats'] });
            void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      socket.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        const delayMs = Math.min(30_000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [enabled, queryClient]);

  return connected;
}
