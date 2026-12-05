/**
 * Where browsers open shared documents (the same settings as apps/realtime/src/main.ts). The
 * public wss:// address comes with the deploy in step 4.9.
 */
export function realtimeUrl(): string {
  return `ws://127.0.0.1:${process.env.REALTIME_PORT || 3004}`;
}
