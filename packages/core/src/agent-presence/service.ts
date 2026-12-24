// Agent presence (step 4.6). Agents hold no WebSocket, so "here" means "made a call about this
// incident in the last minute". Each such call moves the agent's expiry in a Redis sorted set
// per incident (member: agent id, score: when it expires, by Redis's clock). When an agent
// appears, a hint goes out on the incident's channel; apps/realtime then reads the list and
// sends it to the open pages, and again when someone's minute is up.
//
// Kept in Redis only: losing it means agents look absent until their next call. When Redis is
// down, recording does nothing and never fails the agent's call.
import { incidentChannel } from "@incidex/shared";
import type { Actor } from "../actor";
import * as agentsData from "../agents/data";
import { getDb } from "../db";
import { usableRedis } from "../redis";

/** How long an agent stays listed after its last call. */
export const AGENT_PRESENCE_MS = 60_000;

/**
 * Keyed by workspace too: an agent that names another workspace's incident (its call then
 * fails, but this must not depend on that) writes to a key no page of that workspace reads.
 */
const presenceKey = (workspaceId: string, incidentId: string) =>
  `presence:agents:${workspaceId}:${incidentId}`;

// One round trip, atomic, by Redis's clock (processes on other machines may disagree).
// Returns 1 when the agent was not listed before this call.
const RECORD = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local ttl = tonumber(ARGV[2])
local old = redis.call('ZSCORE', KEYS[1], ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
redis.call('ZADD', KEYS[1], now + ttl, ARGV[1])
redis.call('PEXPIRE', KEYS[1], ttl)
if old and tonumber(old) > now then return 0 end
return 1
`;

// The agents listed now and how long each has left, in milliseconds.
const LIST = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
local entries = redis.call('ZRANGE', KEYS[1], 0, -1, 'WITHSCORES')
local result = {}
for i = 1, #entries, 2 do
  table.insert(result, entries[i])
  table.insert(result, tonumber(entries[i + 1]) - now)
end
return result
`;

/**
 * Marks an agent active on an incident, after a call about it succeeded. People are present
 * through their own connection, so this ignores them. Never throws. `ttlMs` is for tests.
 */
export async function recordAgentActivity(
  actor: Actor,
  incidentId: string,
  { ttlMs = AGENT_PRESENCE_MS }: { ttlMs?: number } = {},
): Promise<void> {
  if (actor.type !== "agent") return;
  try {
    const redis = await usableRedis();
    if (!redis) return;
    const appeared = await redis.eval(
      RECORD,
      1,
      presenceKey(actor.workspaceId, incidentId),
      actor.id,
      String(ttlMs),
    );
    if (appeared === 1) {
      await redis.publish(
        incidentChannel(incidentId),
        JSON.stringify({
          type: "agents",
          workspaceId: actor.workspaceId,
          incidentId,
        }),
      );
    }
  } catch (error) {
    console.error("Could not record agent presence:", error);
  }
}

/**
 * Who is working on each of these incidents, by name (the overview page, step U.4). Extra information:
 * when Redis cannot be read the answer is "nobody", and the page still loads.
 */
export async function activeAgentNames(
  workspaceId: string,
  incidentIds: string[],
): Promise<Map<string, string[]>> {
  const names = new Map<string, string[]>();
  if (incidentIds.length === 0) return names;
  try {
    const redis = await usableRedis();
    if (!redis) return names;
    // Sent together on one connection, so this is about one round trip.
    const active = await Promise.all(
      incidentIds.map(async (incidentId) => {
        const flat = (await redis.eval(
          LIST,
          1,
          presenceKey(workspaceId, incidentId),
        )) as (string | number)[];
        const ids = flat.filter((_, i) => i % 2 === 0).map(String);
        return { incidentId, ids };
      }),
    );
    const agents = await agentsData.findAgentNames(getDb(), workspaceId, [
      ...new Set(active.flatMap(({ ids }) => ids)),
    ]);
    for (const { incidentId, ids } of active) {
      const here = agents.filter(({ id }) => ids.includes(id));
      if (here.length > 0) {
        names.set(incidentId, here.map(({ name }) => name).sort());
      }
    }
  } catch (error) {
    console.error("Could not read agent presence:", error);
  }
  return names;
}

export interface ActiveAgent {
  id: string;
  name: string;
  /** How long until it is no longer listed, unless it calls again. */
  expiresInMs: number;
}

/**
 * The agents active on an incident now, by name (apps/realtime, for a document it has already
 * authorized). Throws when Redis cannot be read, so the caller can keep its last list.
 */
export async function listActiveAgents(
  workspaceId: string,
  incidentId: string,
): Promise<ActiveAgent[]> {
  const redis = await usableRedis();
  if (!redis) throw new Error("Redis is unreachable");
  const flat = (await redis.eval(
    LIST,
    1,
    presenceKey(workspaceId, incidentId),
  )) as (string | number)[];
  const left = new Map<string, number>();
  for (let i = 0; i < flat.length; i += 2) {
    left.set(String(flat[i]), Number(flat[i + 1]));
  }
  // Names from Postgres, of this workspace's agents only: a deleted agent drops out here.
  const named = await agentsData.findAgentNames(getDb(), workspaceId, [
    ...left.keys(),
  ]);
  return named
    .map(({ id, name }) => ({ id, name, expiresInMs: left.get(id) ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
