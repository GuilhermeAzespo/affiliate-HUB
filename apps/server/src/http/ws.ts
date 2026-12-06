import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { waManager } from '../channels/whatsapp/manager.js';
import { getEnv } from '../config/env.js';
import { queueEvents } from '../queues/events.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from './auth.js';

interface WsClient {
  readyState: number;
  OPEN: number;
  send(data: string): void;
  close(code?: number, data?: string | Buffer): void;
  on(event: 'close', cb: () => void): void;
}

export async function registerWsRoutes(app: FastifyInstance): Promise<void> {
  const clients = new Set<WsClient>();

  function broadcast(type: string, data: unknown): void {
    const payload = JSON.stringify({ type, data });
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(payload);
      }
    }
  }

  waManager.on('status', (data) => {
    broadcast('wa:status', data);
  });

  waManager.on('qr', async (data: { workspaceId: string; qr: string }) => {
    const qrDataUrl = await QRCode.toDataURL(data.qr).catch(() => null);
    broadcast('wa:qr', { ...data, qrDataUrl });
  });

  queueEvents.on('offer:new', (data) => broadcast('offer:new', data));
  queueEvents.on('dispatch:sent', (data) => broadcast('dispatch:sent', data));
  queueEvents.on('job:error', (data) => broadcast('job:error', data));

  app.get('/ws', { websocket: true }, (socket, req) => {
    const token = req.cookies[SESSION_COOKIE_NAME];
    const session = token ? verifySessionToken(token, getEnv().SESSION_SECRET) : null;

    if (!session) {
      socket.close(4401, 'Não autenticado');
      return;
    }

    const client = socket as unknown as WsClient;
    clients.add(client);
    client.on('close', () => {
      clients.delete(client);
    });
  });
}
