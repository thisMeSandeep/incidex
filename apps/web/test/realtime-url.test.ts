import { afterEach, expect, test, vi } from "vitest";
import { realtimeUrl } from "../lib/realtime-url";

afterEach(() => vi.unstubAllEnvs());

test("in production, browsers connect to the public host, encrypted", () => {
  vi.stubEnv("REALTIME_PUBLIC_HOST", "rt.example.com");
  expect(realtimeUrl()).toBe("wss://rt.example.com");
});

// Compose and .env files pass "" for a variable that is not set.
test.each([undefined, ""])("with the host %j, it is this machine", (host) => {
  vi.stubEnv("REALTIME_PUBLIC_HOST", host);
  vi.stubEnv("REALTIME_PORT", "3104");
  expect(realtimeUrl()).toBe("ws://127.0.0.1:3104");
});
