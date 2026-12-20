import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  SERVER_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@iubat-strangers/shared';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function useSocket(sessionToken: string | null) {
  const [socket, setSocket] = useState<AppSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number>(0);

  useEffect(() => {
    if (!sessionToken) return;

    const s: AppSocket = io({
      auth: { token: sessionToken },
      transports: ['websocket', 'polling'],
    });

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onPresence = (payload: { online: number }) => setOnlineCount(payload.online);

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on(SERVER_EVENTS.PRESENCE_COUNT, onPresence);

    setSocket(s);

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off(SERVER_EVENTS.PRESENCE_COUNT, onPresence);
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [sessionToken]);

  return { socket, connected, onlineCount };
}
