/**
 * Where browsers open shared documents: the public host in production, this machine in
 * development (the same settings as apps/realtime/src/main.ts).
 */
export function realtimeUrl(): string {
  const host = process.env.REALTIME_PUBLIC_HOST;
  return host
    ? `wss://${host}`
    : `ws://127.0.0.1:${process.env.REALTIME_PORT || 3004}`;
}
