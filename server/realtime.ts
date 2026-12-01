import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'http';
import type { IncomingMessage } from 'http';
import { db } from './db.ts';
import { SESSION_COOKIE_NAME } from './auth.ts';

interface HubSocketClient {
  ws: WebSocket;
  userId: number;
  channels: Set<string>;
}

const clients = new Set<HubSocketClient>();

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

function lookupSessionUser(token: string | undefined): number | null {
  if (!token) return null;
  const row = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?')
    .get(token) as { user_id: number; expires_at: string } | undefined;
  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    return null;
  }
  return row.user_id;
}

function authenticateUpgrade(req: IncomingMessage): number | null {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      const uid = lookupSessionUser(cookieToken);
      if (uid) return uid;
    }
    // Legacy query fallback only if no cookie (prefer first-frame auth message)
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const queryToken = urlObj.searchParams.get('token')?.trim();
    return lookupSessionUser(queryToken);
  } catch {
    return null;
  }
}

function canSubscribeChannel(userId: number, channel: string): boolean {
  if (/^room:\d+$/.test(channel)) {
    const roomId = Number(channel.split(':')[1]);
    const room = db
      .prepare('SELECT id, creator_user_id, access_type FROM hub_rooms WHERE id = ?')
      .get(roomId) as { id: number; creator_user_id: number; access_type: string } | undefined;
    if (!room) return false;
    if (room.access_type === 'public' || Number(room.creator_user_id) === userId) {
      return true;
    }
    const member = db
      .prepare("SELECT id FROM hub_room_participants WHERE room_id = ? AND user_id = ? AND status = 'joined'")
      .get(roomId, userId);
    return Boolean(member);
  }
  if (/^squad:\d+$/.test(channel)) {
    const squadId = Number(channel.split(':')[1]);
    const squad = db
      .prepare('SELECT id, creator_user_id, access_type FROM hub_squads WHERE id = ?')
      .get(squadId) as { id: number; creator_user_id: number; access_type: string } | undefined;
    if (!squad) return false;
    if (squad.access_type === 'open' || Number(squad.creator_user_id) === userId) {
      return true;
    }
    const member = db
      .prepare("SELECT id FROM hub_squad_members WHERE squad_id = ? AND user_id = ? AND status = 'joined'")
      .get(squadId, userId);
    return Boolean(member);
  }
  return false;
}

export function getChannelPresenceCount(channel: string): number {
  const uniq = new Set<number>();
  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN && c.channels.has(channel)) {
      uniq.add(c.userId);
    }
  }
  return uniq.size;
}

export function broadcastHubEvent(channel: string, type: string, payload: unknown): void {
  const msg = JSON.stringify({
    channel,
    type,
    payload,
    ts: Date.now(),
  });
  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN && c.channels.has(channel)) {
      try {
        c.ws.send(msg);
      } catch {
        // Ignore transient write errors on closing sockets
      }
    }
  }
}

export function initRealtimeWs(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws/hub') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    let authedUserId = authenticateUpgrade(req);
    let client: HubSocketClient | null = null;
    let authTimeout: ReturnType<typeof setTimeout> | null = null;

    const finalizeAuth = (uid: number) => {
      if (client) return;
      if (authTimeout) {
        clearTimeout(authTimeout);
        authTimeout = null;
      }
      client = {
        ws,
        userId: uid,
        channels: new Set<string>(),
      };
      clients.add(client);
      ws.send(JSON.stringify({ type: 'connected', userId: uid, ts: Date.now() }));
    };

    if (authedUserId) {
      finalizeAuth(authedUserId);
    } else {
      authTimeout = setTimeout(() => {
        if (!authedUserId) {
          ws.close(4001, 'Authentication required');
        }
      }, 5000);
    }

    ws.on('message', (raw: Buffer | string) => {
      try {
        const parsed = JSON.parse(String(raw)) as { type?: string; channel?: string; token?: string };

        if (parsed.type === 'auth') {
          if (!authedUserId && typeof parsed.token === 'string') {
            const uid = lookupSessionUser(parsed.token.trim());
            if (uid) {
              authedUserId = uid;
              finalizeAuth(uid);
              return;
            }
          }
          if (!authedUserId) {
            ws.close(4001, 'Authentication required');
          }
          return;
        }

        if (!authedUserId || !client) {
          ws.close(4001, 'Authentication required');
          return;
        }

        const channel = typeof parsed.channel === 'string' ? parsed.channel.trim() : '';

        if (parsed.type === 'subscribe' && channel && canSubscribeChannel(authedUserId, channel)) {
          client.channels.add(channel);
          ws.send(
            JSON.stringify({
              type: 'subscribed',
              channel,
              onlineCount: getChannelPresenceCount(channel),
            })
          );
          broadcastHubEvent(channel, 'presence', { onlineCount: getChannelPresenceCount(channel) });
        } else if (parsed.type === 'unsubscribe' && channel) {
          client.channels.delete(channel);
          broadcastHubEvent(channel, 'presence', { onlineCount: getChannelPresenceCount(channel) });
        } else if (parsed.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed messages cleanly
      }
    });

    ws.on('close', () => {
      if (!client) return;
      const leftChannels = Array.from(client.channels);
      clients.delete(client);
      for (const ch of leftChannels) {
        broadcastHubEvent(ch, 'presence', { onlineCount: getChannelPresenceCount(ch) });
      }
    });
  });

  return wss;
}
