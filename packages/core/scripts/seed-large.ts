// Empties the LOCAL dev database and fills one workspace with a year of made-up data, to see how
// the pages look and behave with a lot of it: long lists, a 300-event timeline, 200-line logs.
//
//   bun run db:seed:large --keep you@example.com [--keep other@example.com]
//
// EVERYTHING else is deleted: all workspaces, and every account not named with --keep. The kept
// accounts stay logged in and become members: the first one admin, the others responders.
// It writes rows directly, unlike the app, because core's services stamp the current time and
// this needs a past. Postgres' own rules still check every row, and it is one transaction: if
// anything fails, nothing was deleted.
import { createHash, randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import * as s from "@incidex/db";
import {
  AI_GENERATED_MARK,
  DOCUMENT_FIELD,
  EVENT_REF_MARK,
  type FindingConfidence,
  type FindingKind,
  type IncidentStatus,
  type TimelineEventType,
} from "@incidex/shared";
import { hashPassword } from "better-auth/crypto";
import { inArray, notInArray } from "drizzle-orm";
import * as Y from "yjs";

const USAGE =
  "Usage: bun run db:seed:large --keep <email> [--keep <email>]\n" +
  "  Deletes everything in the local database except the accounts named.";

/** A mistake by the person running this: shown without a stack trace. */
class Mistake extends Error {}

const SLUG = "northwind";
/** For the made-up members, who exist only on this computer. */
const PASSWORD = "incidex-demo-2026";

type EventRow = typeof s.timelineEvents.$inferInsert & {
  id: string;
  occurredAt: Date;
};
type SolutionRow = typeof s.solutions.$inferInsert & {
  id: string;
  usageCount: number;
};

// The same choices on every run; only the times move with today.
let seed = 20261225;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
const chance = (p: number) => rnd() < p;
const shuffle = <T>(a: T[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = int(0, i);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};
const MIN = 60_000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR,
  NOW = Date.now();
/** A UUID v7 made at `ms`: lists sort by id, so an id must be as old as its row. */
const idAt = (ms: number) => {
  const h = Math.floor(ms).toString(16).padStart(12, "0"),
    r = randomBytes(10).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8)}-7${r.slice(0, 3)}-${"89ab"[int(0, 3)]}${r.slice(3, 6)}-${r.slice(6, 18)}`;
};
const past = (ms: number) => new Date(Math.min(ms, NOW - 1000));
const hhmm = (d: Date) => d.toISOString().slice(11, 16);

interface Kind {
  t: string;
  d: string;
  cause: string;
  not: string;
  fix: string;
  sol: string;
  tags: string[];
  log: string;
  acts: string[];
  todo: string[];
}
const kinds: Kind[] = [
  {
    t: "returns 502 for a share of requests",
    d: "Requests fail with 502 after about 30 seconds. The load balancer marks pods unhealthy and brings them back a minute later.",
    cause:
      "The last release lowered the database pool from 50 to 10 connections, and peak traffic uses them all.",
    not: "The payment provider is slow.",
    fix: "Set DB_POOL_MAX back to 50 and restart the pods one at a time.",
    sol: "Raise the connection pool after 502s under load",
    tags: ["postgres", "connection-pool", "deploy"],
    log: "ERROR timeout acquiring connection from pool (size=10, waiting={n})",
    acts: [
      "Rolled back to the previous release.",
      "Raised DB_POOL_MAX from 10 to 50.",
      "Restarted the pods one at a time.",
    ],
    todo: [
      "Alert when the pool is more than 80% used",
      "Review pool settings in every release",
    ],
  },
  {
    t: "runs out of disk space",
    d: "The data volume is 97% full and grows by about 2 GB an hour. Writes will stop when it is full.",
    cause:
      "WAL files are kept for a replication slot whose consumer was removed last month.",
    not: "A large import is filling the volume.",
    fix: "Drop the unused replication slot, then run a checkpoint. Space comes back within minutes.",
    sol: "Drop unused replication slots when WAL fills the disk",
    tags: ["postgres", "disk", "replication"],
    log: "WARN  pg_wal size={n}GB slot=analytics_old active=f",
    acts: [
      "Added 100 GB to the volume to gain time.",
      "Dropped the slot analytics_old.",
      "Ran a checkpoint; 180 GB were freed.",
    ],
    todo: ["Alert on inactive replication slots", "Set max_slot_wal_keep_size"],
  },
  {
    t: "is slow for users in Asia",
    d: "Page loads take 6 to 9 seconds from Singapore and Mumbai, and under 1 second from Europe.",
    cause:
      "The CDN stopped caching after a response header changed to private, so every request goes to Frankfurt.",
    not: "The Singapore region has a network problem.",
    fix: "Send Cache-Control: public, max-age=3600 for static responses and purge the CDN.",
    sol: "Restore CDN caching when Cache-Control turned private",
    tags: ["cdn", "latency", "caching"],
    log: "GET /assets/app.js x-cache=MISS age=0 origin=fra1 ms={n}",
    acts: [
      "Compared response headers with last week's.",
      "Restored the Cache-Control header.",
      "Purged the CDN.",
    ],
    todo: ["Test cache headers in CI", "Add a latency check from Singapore"],
  },
  {
    t: "sends duplicate webhooks",
    d: "Customers report the same event two or three times. Some of them charged people twice.",
    cause:
      "The worker acknowledges a job after sending. A slow receiver makes the job time out and run again.",
    not: "Customers registered the same endpoint twice.",
    fix: "Send an idempotency key with every webhook and raise the job timeout above the HTTP timeout.",
    sol: "Stop duplicate webhooks with an idempotency key",
    tags: ["webhooks", "queue", "idempotency"],
    log: "WARN job stalled, retrying id=wh_{n} attempt=2",
    acts: [
      "Paused the retry queue.",
      "Raised the job timeout from 10 to 60 seconds.",
      "Resumed the queue and watched it for 20 minutes.",
    ],
    todo: [
      "Tell customers how to use the idempotency key",
      "Write a test for a slow receiver",
    ],
  },
  {
    t: "crashes with out-of-memory errors",
    d: "Pods are killed every 40 minutes. Memory grows in a straight line from the moment they start.",
    cause: "An in-memory cache keyed by request id never removes its entries.",
    not: "Traffic doubled overnight.",
    fix: "Limit the cache to 5,000 entries with an LRU policy.",
    sol: "Limit the in-memory cache that grew without end",
    tags: ["memory-leak", "kubernetes", "caching"],
    log: "OOMKilled exitCode=137 rss={n}Mi limit=1024Mi",
    acts: [
      "Doubled the memory limit to gain time.",
      "Took a heap snapshot.",
      "Deployed the cache limit.",
    ],
    todo: [
      "Alert when memory grows for 30 minutes",
      "Forbid unbounded Maps in code review",
    ],
  },
  {
    t: "rejects valid logins",
    d: "About one login in five fails with “session expired”, also right after signing in.",
    cause:
      "One of five servers has a clock that is 4 minutes ahead, so its tokens are not valid yet elsewhere.",
    not: "The session store lost data.",
    fix: "Restart chrony on the server and allow 60 seconds of clock difference when checking tokens.",
    sol: "Fix failed logins caused by a server clock that drifted",
    tags: ["auth", "clock-skew", "jwt"],
    log: "JsonWebTokenError: jwt not active (nbf is {n}s in the future)",
    acts: [
      "Took the server out of the load balancer.",
      "Restarted chrony; the clock is correct again.",
      "Put the server back.",
    ],
    todo: [
      "Alert when a clock is off by more than a second",
      "Allow 60 seconds of difference",
    ],
  },
  {
    t: "delivers emails 30 minutes late",
    d: "Password reset emails arrive after the link in them has expired. Support has 40 tickets.",
    cause:
      "A newsletter of 200,000 emails uses the same queue as password resets.",
    not: "The email provider is limiting us.",
    fix: "Move newsletters to their own queue with a lower priority.",
    sol: "Give urgent emails their own queue",
    tags: ["email", "queue", "priority"],
    log: "INFO queue=email waiting={n} oldest=31m",
    acts: [
      "Paused the newsletter.",
      "Added four more workers.",
      "Moved newsletters to a separate queue.",
    ],
    todo: [
      "Alert when an email waits more than 2 minutes",
      "Ask marketing to announce large sends",
    ],
  },
  {
    t: "shows stale prices",
    d: "Prices changed at 09:00 but the shop still shows yesterday's. Orders use the new ones, so totals do not match.",
    cause:
      "The event that clears the cache is published before the transaction commits, so the old price is cached again.",
    not: "The import did not run.",
    fix: "Publish the event after the commit.",
    sol: "Clear the cache after the commit, not before",
    tags: ["caching", "redis", "race-condition"],
    log: "DEBUG cache fill key=price:{n} version=old",
    acts: [
      "Cleared the price cache by hand.",
      "Put a banner on the shop.",
      "Deployed the change that publishes after the commit.",
    ],
    todo: [
      "Refund the orders with a wrong total",
      "Check other events published inside transactions",
    ],
  },
  {
    t: "fails after a certificate expired",
    d: "Every call fails with a TLS error since midnight UTC. Nothing was deployed.",
    cause:
      "The renewal job has failed for 30 days because its DNS token was revoked.",
    not: "The other side changed its ciphers.",
    fix: "Create a new DNS token and run the renewal by hand.",
    sol: "Renew a certificate when the DNS token was revoked",
    tags: ["tls", "certificate", "dns"],
    log: "x509: certificate has expired or is not yet valid (attempt {n})",
    acts: [
      "Issued a certificate by hand.",
      "Reloaded the proxies.",
      "Replaced the DNS token.",
    ],
    todo: [
      "Alert 14 days before a certificate expires",
      "Send failures of the renewal job to the team",
    ],
  },
  {
    t: "times out on large exports",
    d: "Exports with more than 50,000 rows stop at 60 seconds with an empty file.",
    cause:
      "The query has no index for the new “archived” filter and reads the whole table.",
    not: "The storage bucket is slow.",
    fix: "Add an index on (workspace_id, archived, created_at), created concurrently.",
    sol: "Add the missing index behind slow exports",
    tags: ["postgres", "slow-query", "index"],
    log: "LOG  duration: {n}.21 ms  statement: SELECT * FROM orders WHERE archived = false",
    acts: [
      "Found the slow query with pg_stat_statements.",
      "Created the index concurrently.",
      "Ran the largest export again: 9 seconds.",
    ],
    todo: [
      "Move exports to a background job",
      "Review slow queries every week",
    ],
  },
  {
    t: "has growing consumer lag",
    d: "Events are processed 25 minutes late and the delay grows. Dashboards show old numbers.",
    cause:
      "One message is malformed. The consumer crashes on it and starts again from the same place.",
    not: "There are too few partitions.",
    fix: "Skip messages that cannot be read and store them in a dead-letter topic.",
    sol: "Send unreadable messages to a dead-letter topic",
    tags: ["kafka", "queue", "consumer-lag"],
    log: "ERROR cannot parse message offset={n} partition=3, restarting",
    acts: [
      "Skipped the message by hand.",
      "Added three consumers to catch up.",
      "Deployed the dead-letter topic.",
    ],
    todo: [
      "Alert on lag above 5 minutes",
      "Validate messages before they are sent",
    ],
  },
  {
    t: "deadlocks during the nightly job",
    d: "Between 02:00 and 02:20, writes fail with “deadlock detected”. About 300 orders were lost.",
    cause:
      "The job updates rows by date, while the API updates them by id, so they lock each other's rows.",
    not: "The database needs more CPU.",
    fix: "Lock rows in the order of their id in both places.",
    sol: "Lock rows in one order to avoid deadlocks",
    tags: ["postgres", "deadlock", "cron"],
    log: "ERROR: deadlock detected DETAIL: Process {n} waits for ShareLock",
    acts: [
      "Stopped the nightly job.",
      "Put the 300 orders back from the log.",
      "Deployed the fixed order of locks.",
    ],
    todo: [
      "Retry a transaction that hit a deadlock",
      "Move the job to smaller batches",
    ],
  },
  {
    t: "is blocked by rate limits",
    d: "Calls to the partner API return 429 since the morning. Sync is stopped for all customers.",
    cause: "A retry without a delay sends 40 times the normal number of calls.",
    not: "The partner lowered our limit.",
    fix: "Wait longer after each failed call, with some randomness, and stop after five tries.",
    sol: "Add backoff to retries that caused rate limits",
    tags: ["rate-limit", "retries", "third-party"],
    log: "HTTP 429 retry-after=60 calls_last_minute={n}",
    acts: [
      "Turned the sync off.",
      "Asked the partner to reset the limit.",
      "Deployed the backoff and turned the sync on.",
    ],
    todo: [
      "Show the partner's limit on a dashboard",
      "Share one HTTP client with backoff",
    ],
  },
  {
    t: "loses uploads over 10 MB",
    d: "Large files show “uploaded”, but the file is missing later. Small files are fine.",
    cause: "The new proxy cuts the request at 10 MB and answers 200.",
    not: "The bucket is full.",
    fix: "Set client_max_body_size to 200m and refuse uploads whose size does not match.",
    sol: "Raise the proxy's body limit for large uploads",
    tags: ["nginx", "uploads", "config"],
    log: "client intended to send too large body: {n} bytes",
    acts: [
      "Raised the limit in the proxy.",
      "Listed the files that were cut.",
      "Emailed the customers concerned.",
    ],
    todo: ["Compare checksums after an upload", "Test a 100 MB upload in CI"],
  },
  {
    t: "returns empty search results",
    d: "Search finds nothing created since yesterday. Older items are found.",
    cause: "The index alias still points to the old index after a rebuild.",
    not: "The indexing job is not running.",
    fix: "Move the alias to the new index and index the missing day again.",
    sol: "Point the search alias to the rebuilt index",
    tags: ["search", "elasticsearch", "alias"],
    log: "WARN alias=products index=products_v{n} docs=0 since deploy",
    acts: [
      "Moved the alias.",
      "Indexed the last 24 hours again.",
      "Compared counts with the database.",
    ],
    todo: [
      "Move the alias inside the rebuild script",
      "Compare counts every hour",
    ],
  },
  {
    t: "fails to start after a config change",
    d: "New pods stop at startup. The old ones still serve traffic, but no release is possible.",
    cause:
      "A secret was renamed in one environment only, so a required variable is missing.",
    not: "The image is broken.",
    fix: "Add the secret under its new name and check the variables in CI.",
    sol: "Check required variables before a release",
    tags: ["config", "secrets", "kubernetes"],
    log: "FATAL missing environment variable PAYMENTS_KEY (restart {n})",
    acts: [
      "Stopped the rollout.",
      "Added the secret under its new name.",
      "Released again without errors.",
    ],
    todo: [
      "Compare variables between environments in CI",
      "Write down how to rename a secret",
    ],
  },
];
const services = [
  "Checkout API",
  "Payments worker",
  "Auth service",
  "Search",
  "Email service",
  "Orders database",
  "Image CDN",
  "Billing",
  "Mobile API",
  "Reports",
  "Webhooks gateway",
  "Inventory sync",
  "Admin dashboard",
  "Notifications",
  "Partner API",
  "Data pipeline",
];
const comms = [
  "Posted on the status page: we are investigating.",
  "Told support what to answer customers.",
  "Posted an update: a fix is being tested.",
  "Called the on-call engineer of the platform team.",
  "Told the account managers of the three largest customers.",
  "Closed the status page entry.",
];
const looks = [
  "Error rate is back under 1% in one region only.",
  "CPU and memory are normal on every pod.",
  "The first error is 4 minutes after the release.",
  "Only requests with a cold cache are affected.",
  "The graphs show the same pattern last Tuesday, shorter.",
  "Latency is normal again, errors are not.",
  "Nothing unusual in the database logs.",
];
const checks = [
  "Compared the config with last week's.",
  "Increased the number of pods from 6 to 12.",
  "Turned off the feature flag for 10% of users.",
  "Started a packet capture.",
  "Ran the smoke tests: 41 passed, 2 failed.",
  "Asked the database team to look at locks.",
];

const longLog = (k: Kind, at: number, lines: number, max: number) => {
  const out: string[] = [];
  for (let i = 0; i < lines; i++)
    out.push(
      `${new Date(at + i * 1700).toISOString()} pod-${int(1, 12)} ${k.log.replace("{n}", String(int(12, 9800)))}`,
    );
  let text = out.join("\n");
  if (text.length > max) text = text.slice(0, text.lastIndexOf("\n", max));
  return text;
};

type Block =
  | { h: string }
  | {
      p: (string | { ev: { id: string; at: Date } })[];
      ai?: boolean;
      bullet?: boolean;
    };
// The structure the editor saves (Tiptap's node names): it deletes what it does not know.
function writeBlocks(f: Y.XmlFragment, blocks: Block[]) {
  let list: Y.XmlElement | undefined;
  for (const b of blocks) {
    const text = new Y.XmlText();
    if ("h" in b) {
      list = undefined;
      const h = new Y.XmlElement("heading");
      f.push([h]);
      h.setAttribute("level", 2 as never);
      h.insert(0, [text]);
      text.insert(0, b.h);
      continue;
    }
    const para = new Y.XmlElement("paragraph");
    if (b.bullet) {
      if (!list) {
        list = new Y.XmlElement("bulletList");
        f.push([list]);
      }
      const li = new Y.XmlElement("listItem");
      list.push([li]);
      li.insert(0, [para]);
    } else {
      list = undefined;
      f.push([para]);
    }
    para.insert(0, [text]);
    const ai = b.ai ? { [AI_GENERATED_MARK]: {} } : {};
    for (const x of b.p) {
      if (typeof x === "string") text.insert(text.length, x, ai);
      else {
        text.insert(text.length, " (", ai);
        text.insert(text.length, `${hhmm(x.ev.at)} UTC`, {
          ...ai,
          [EVENT_REF_MARK]: { eventId: x.ev.id },
        });
        text.insert(text.length, ")", ai);
      }
    }
  }
}
const docOf = (fields: Record<string, Block[]>) => {
  const d = new Y.Doc();
  for (const [f, b] of Object.entries(fields))
    writeBlocks(d.getXmlFragment(f), b);
  return Y.encodeStateAsUpdate(d);
};

function readKeep(): string[] {
  let keep: string[] | undefined;
  try {
    ({ keep } = parseArgs({
      options: { keep: { type: "string", multiple: true } },
    }).values);
  } catch (error) {
    throw new Mistake(`${(error as Error).message}\n\n${USAGE}`);
  }
  if (!keep?.length) throw new Mistake(USAGE);
  return [...new Set(keep.map((email) => email.trim().toLowerCase()))];
}

/** Only a database on this computer: this deletes nearly everything. */
function localDatabase(): string {
  s.loadRootEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Mistake("DATABASE_URL is not set.");
  const { hostname } = new URL(url);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    throw new Mistake(
      `Refused: DATABASE_URL points at ${hostname}, not at this computer.`,
    );
  }
  return url;
}

async function main() {
  const keep = readKeep();
  const { db, pool } = s.createDb(localDatabase(), {
    max: 1,
    statementTimeoutMs: 60_000,
  });
  try {
    await db.transaction(async (tx) => {
      const accounts = await tx
        .select({ id: s.users.id, email: s.users.email })
        .from(s.users)
        .where(inArray(s.users.email, keep));
      const kept = keep.map((email) => {
        const account = accounts.find((a) => a.email === email);
        if (!account)
          throw new Mistake(
            `No account with the email ${email}. Nothing was deleted.`,
          );
        return account.id;
      });
      const [me = "", ...others] = kept;

      await tx.delete(s.workspaces); // everything in them goes with them
      await tx.delete(s.users).where(notInArray(s.users.id, kept));
      await tx.delete(s.verifications);

      const born = NOW - 372 * DAY;
      const ws = idAt(born);
      await tx.insert(s.workspaces).values({
        id: ws,
        name: "Northwind",
        slug: SLUG,
        description:
          "The team that keeps the Northwind shop, its payments and its partner integrations running.",
        createdAt: new Date(born),
      });
      const people = [
        {
          name: "Priya Raman",
          email: "priya@northwind.test",
          role: "responder",
        },
        {
          name: "Marcus Lindqvist",
          email: "marcus@northwind.test",
          role: "responder",
        },
        {
          name: "Aiko Tanaka",
          email: "aiko@northwind.test",
          role: "responder",
        },
        { name: "Tom Okafor", email: "tom@northwind.test", role: "viewer" },
      ].map((p, i) => ({
        ...p,
        id: idAt(born + (i + 1) * HOUR),
        at: new Date(born + (i + 1) * HOUR),
      }));
      await tx.insert(s.users).values(
        people.map((p) => ({
          id: p.id,
          name: p.name,
          email: p.email,
          emailVerified: true,
          createdAt: p.at,
          updatedAt: p.at,
        })),
      );
      const hash = await hashPassword(PASSWORD);
      await tx.insert(s.accounts).values(
        people.map((p) => ({
          userId: p.id,
          accountId: p.id,
          providerId: "credential",
          password: hash,
        })),
      );
      await tx.insert(s.members).values([
        {
          workspaceId: ws,
          userId: me,
          role: "admin",
          createdAt: new Date(born),
        },
        ...others.map((userId) => ({
          workspaceId: ws,
          userId,
          role: "responder",
          createdAt: new Date(born + MIN),
        })),
        ...people.map((p) => ({
          workspaceId: ws,
          userId: p.id,
          role: p.role,
          createdAt: p.at,
        })),
      ]);
      await tx.insert(s.invitations).values(
        [
          "nina@northwind.test",
          "contractor.with.a.rather.long.address@partner-agency.test",
        ].map((email) => ({
          workspaceId: ws,
          email,
          role: "responder",
          tokenHash: createHash("sha256").update(randomBytes(32)).digest("hex"),
          invitedByUserId: me,
          expiresAt: new Date(NOW + 5 * DAY),
        })),
      );
      const agent = (name: string, i: number) => ({
        id: idAt(born + DAY + i),
        workspaceId: ws,
        name,
        createdByUserId: me,
        createdAt: new Date(born + DAY),
      });
      const claude = agent("Claude Code", 0);
      const watcher = agent("Log watcher", 1);
      const agents = [claude, watcher, agent("Release bot", 2)];
      await tx.insert(s.agents).values(agents);

      const crew = [me, me, ...others, ...people.slice(0, 3).map((p) => p.id)];
      const by = (agentShare: number) =>
        chance(agentShare)
          ? { createdByUserId: null, createdByAgentId: pick(agents).id }
          : { createdByUserId: pick(crew), createdByAgentId: null };

      const TOTAL = 240,
        OPEN = 16;
      const combos = shuffle(
        kinds.flatMap((k, ki) => services.map((svc) => ({ k, ki, svc }))),
      ).slice(0, TOTAL);
      const starts = [
        ...Array.from(
          { length: TOTAL - OPEN },
          () => NOW - 3 * DAY - rnd() * 360 * DAY,
        ),
        ...[
          0.2, 0.7, 1.5, 2.4, 4, 6, 9, 14, 20, 27, 36, 50, 66, 90, 130, 220,
        ].map((h) => NOW - h * HOUR),
      ].sort((a, b) => a - b);

      const incidents: (typeof s.incidents.$inferInsert)[] = [];
      const events: EventRow[] = [];
      const findings: (typeof s.findings.$inferInsert)[] = [];
      const todos: (typeof s.actionItems.$inferInsert)[] = [];
      const docs: (typeof s.documents.$inferInsert)[] = [];
      const sols: SolutionRow[] = [];
      const uses: (typeof s.solutionUses.$inferInsert)[] = [];
      const suggestions: (typeof s.postmortemSuggestions.$inferInsert)[] = [];
      const solsByKind = new Map<number, SolutionRow[]>();
      const openStatus: IncidentStatus[] = [
        "investigating",
        "investigating",
        "identified",
        "investigating",
        "mitigated",
        "identified",
        "investigating",
        "mitigated",
      ];
      combos.forEach(({ k, ki, svc }, i) => {
        const start = starts[i] as number,
          openNo = i - (TOTAL - OPEN),
          open = openNo >= 0;
        const id = idAt(start + 2 * MIN);
        const big = i === TOTAL - 4; // One open incident with a very long timeline.
        const r = rnd();
        const severity = big
          ? "SEV1"
          : r < 0.1
            ? "SEV1"
            : r < 0.35
              ? "SEV2"
              : r < 0.75
                ? "SEV3"
                : "SEV4";
        const status: IncidentStatus = open
          ? big
            ? "identified"
            : (openStatus[(OPEN - 1 - openNo) % openStatus.length] ??
              "investigating")
          : "resolved";
        const lasted =
          severity === "SEV1"
            ? int(25, 420)
            : severity === "SEV2"
              ? int(40, 900)
              : int(60, 4000);
        const end = open
          ? NOW - 2 * MIN
          : Math.min(start + lasted * MIN, NOW - DAY);
        const commander = open && openNo % 3 === 1 ? null : pick(crew);
        let title = `${svc} ${k.t}`;
        if (i % 41 === 7)
          title =
            `${title}, first seen by customers in the EU region after the Tuesday release and again, for a shorter time, after the rollback on the same evening`.slice(
              0,
              200,
            );
        let description = k.d;
        if (chance(0.5))
          description += `\n\nFirst report: ${pick(["an alert", "a customer on chat", "support", "a failed smoke test", "an engineer on call"])}. ${pick(looks)}`;
        if (i % 17 === 3)
          description += `\n\nWhat we know so far:\n${[...looks, ...checks].map((x) => `- ${x}`).join("\n")}\n\n${longLog(k, start, 25, 6000)}`;
        const at = (p: number) => past(start + (end - start) * p);
        incidents.push({
          id,
          workspaceId: ws,
          title,
          description,
          severity,
          status,
          commanderId: commander,
          ...by(0.18),
          startedAt: new Date(start),
          resolvedAt: open ? null : new Date(end),
          createdAt: past(start + 2 * MIN),
          updatedAt: past(end),
        });

        const ev = (
          when: Date,
          eventType: TimelineEventType,
          body: string,
          author: ReturnType<typeof by> = by(0.3),
        ) => {
          const e: EventRow = {
            id: idAt(when.getTime()),
            workspaceId: ws,
            incidentId: id,
            occurredAt: when,
            eventType,
            body,
            ...author,
            createdAt: when,
            updatedAt: when,
          };
          events.push(e);
          return e;
        };
        const detect = ev(past(start), "detection", `Alert: ${svc} ${k.t}.`, {
          createdByUserId: null,
          createdByAgentId: watcher.id,
        });
        ev(
          at(0.05),
          "finding",
          `In the logs of ${svc}:\n${longLog(k, start, int(1, 6), 4900)}`,
        );
        if (chance(0.6))
          ev(at(0.08), "communication", comms[0] as string, by(0));
        const extra = big
          ? 300
          : severity === "SEV1"
            ? int(12, 45)
            : severity === "SEV2"
              ? int(6, 22)
              : int(0, 9);
        for (let n = 0; n < extra; n++) {
          const type = pick([
            "finding",
            "action",
            "action",
            "communication",
            "detection",
          ] as const);
          const body =
            type === "finding"
              ? pick(looks)
              : type === "action"
                ? pick(checks)
                : type === "communication"
                  ? pick(comms.slice(0, 5))
                  : `Alert again: ${k.log.replace("{n}", String(int(10, 5000)))}`;
          ev(
            at(0.1 + 0.75 * rnd()),
            type,
            body,
            by(type === "communication" ? 0 : 0.35),
          );
        }
        if (i % 23 === 5 || big)
          ev(at(0.3), "finding", longLog(k, start, 200, 4990), {
            createdByUserId: null,
            createdByAgentId: claude.id,
          });
        const human = () => by(0);
        const path: IncidentStatus[] =
          status === "investigating"
            ? []
            : status === "identified"
              ? ["identified"]
              : status === "mitigated"
                ? ["identified", "mitigated"]
                : ["identified", "mitigated", "resolved"];
        let from: IncidentStatus = "investigating";
        const found = path.length
          ? ev(at(0.45), "finding", k.cause)
          : undefined;
        const fixes: EventRow[] = [];
        if (status === "mitigated" || status === "resolved")
          for (const [n, a] of k.acts.entries())
            fixes.push(ev(at(0.55 + n * 0.1), "action", a));
        else if (path.length)
          fixes.push(ev(at(0.6), "action", k.acts[0] as string));
        path.forEach((to, n) => {
          ev(
            to === "resolved" ? new Date(end) : at(n === 0 ? 0.47 : 0.78),
            "action",
            `Status changed from ${from} to ${to}.`,
            human(),
          );
          from = to;
        });

        const finding = (
          when: Date,
          kind: FindingKind,
          statement: string,
          confidence: FindingConfidence,
          evidence: string,
        ) => {
          const a = by(0.55);
          findings.push({
            id: idAt(when.getTime()),
            workspaceId: ws,
            incidentId: id,
            kind,
            statement,
            confidence,
            evidence,
            ...a,
            ...(a.createdByAgentId && kind === "root_cause"
              ? { updatedByUserId: pick(crew) }
              : {}),
            createdAt: when,
            updatedAt: when,
          });
        };
        finding(
          at(0.2),
          "hypothesis",
          k.not,
          "low",
          chance(0.7) ? pick(looks) : "",
        );
        if (chance(0.5) || big)
          finding(
            at(0.35),
            "hypothesis",
            `Something changed in ${svc} shortly before the first error.`,
            "medium",
            longLog(k, start, int(2, 8), 19000),
          );
        if (big)
          for (let n = 0; n < 9; n++)
            finding(
              at(0.36 + n / 100),
              "hypothesis",
              pick(kinds).cause,
              pick(["low", "medium"] as const),
              n === 4 ? longLog(k, start, 200, 19000) : pick(looks),
            );
        if (path.length)
          finding(
            at(0.46),
            "root_cause",
            k.cause,
            chance(0.75) ? "high" : "medium",
            longLog(k, start, i % 29 === 0 ? 150 : int(2, 10), 19000),
          );

        const nTodo = big
          ? 14
          : open
            ? int(0, 3)
            : severity === "SEV1"
              ? int(2, 6)
              : severity === "SEV2"
                ? int(1, 4)
                : int(0, 2);
        const pool = [
          ...k.todo,
          "Write down what to do when this happens again",
          `Add ${svc} to the weekly review`,
          "Update the on-call guide",
          "Add a graph for this to the main dashboard",
          "Remove the temporary limits",
          "Plan a practice run with the team",
        ];
        for (let n = 0; n < nTodo; n++) {
          const made = at(0.8 + rnd() * 0.2),
            age = (NOW - made.getTime()) / DAY;
          const done = age > 21 ? chance(0.96) : chance(0.35);
          const due = chance(0.75)
            ? new Date(made.getTime() + int(3, 30) * DAY)
                .toISOString()
                .slice(0, 10)
            : null;
          const doneAt = done
            ? past(
                made.getTime() +
                  rnd() * Math.min(20 * DAY, NOW - made.getTime()),
              )
            : null;
          todos.push({
            id: idAt(made.getTime() + n),
            workspaceId: ws,
            incidentId: id,
            title: pool[n % pool.length] ?? "Update the on-call guide",
            ownerId: chance(0.85) ? pick(crew) : null,
            dueDate: due,
            doneAt,
            ...by(0.1),
            createdAt: made,
            updatedAt: doneAt ?? made,
          });
        }

        if (big || chance(open ? 0.6 : 0.5))
          docs.push({
            workspaceId: ws,
            incidentId: id,
            kind: "notes",
            state: docOf({
              [DOCUMENT_FIELD]: [
                { h: "What we see" },
                { p: [k.d] },
                ...looks
                  .slice(0, big ? 7 : int(1, 4))
                  .map((x) => ({ p: [x], bullet: true })),
                { h: "Tried so far" },
                ...checks
                  .slice(0, big ? 6 : int(1, 4))
                  .map((x) => ({ p: [x], bullet: true })),
                ...(big
                  ? Array.from({ length: 12 }, (_, n) => [
                      { h: `Call ${n + 1}` },
                      { p: [`${pick(looks)} ${pick(checks)} ${pick(looks)}`] },
                    ]).flat()
                  : []),
                { h: "Open questions" },
                { p: [`Could it be this? ${k.not}`] },
              ] as Block[],
            }),
            createdAt: at(0.1),
            updatedAt: at(0.9),
          });

        const known = solsByKind.get(ki) ?? [];
        if (!open) {
          if (known.length && chance(0.45))
            for (const sol of shuffle([...known]).slice(0, int(1, 2))) {
              uses.push({
                workspaceId: ws,
                solutionId: sol.id,
                incidentId: id,
                ...by(0.3),
                createdAt: new Date(end),
              });
              sol.usageCount++;
            }
          if (chance(0.55)) {
            const made = past(end + int(5, 600) * MIN);
            const sol: SolutionRow = {
              id: idAt(made.getTime()),
              workspaceId: ws,
              incidentId: id,
              title: `${k.sol} (${svc})`,
              symptoms: `${svc} ${k.t}.\n\n${k.d}\n\n${longLog(k, start, int(1, 5), 5000)}`,
              rootCause: chance(0.9) ? k.cause : "",
              fix: `${k.fix}\n\nSteps:\n${k.acts.map((a, n) => `${n + 1}. ${a}`).join("\n")}`,
              link: chance(0.6)
                ? `https://github.com/northwind-demo/${svc.toLowerCase().replace(/ /g, "-")}/pull/${int(40, 2900)}`
                : "",
              tags: [
                ...k.tags,
                ...(chance(0.6) ? [svc.toLowerCase().replace(/ /g, "-")] : []),
              ],
              usageCount: 0,
              ...by(0.4),
              createdAt: made,
              updatedAt: made,
            };
            sols.push(sol);
            solsByKind.set(ki, [...known, sol]);
          }
          const major = severity === "SEV1" || severity === "SEV2";
          if (major ? chance(0.75) : chance(0.12)) {
            const ai = chance(0.3),
              made = past(end + DAY / 2),
              ref = (e: EventRow) => ({ ev: { id: e.id, at: e.occurredAt } });
            docs.push({
              workspaceId: ws,
              incidentId: id,
              kind: "postmortem",
              createdAt: made,
              updatedAt: made,
              state: docOf({
                summary: [
                  {
                    p: [
                      `${title}. It took ${Math.round((end - start) / MIN)} minutes to solve.`,
                    ],
                    ai,
                  },
                  { p: [k.cause], ai },
                ],
                impact: [
                  { p: [k.d], ai },
                  {
                    p: [`About ${int(2, 60)}% of requests were affected.`],
                    ai,
                  },
                ],
                timelineHighlights: [
                  { p: ["The first alert", ref(detect)], bullet: true, ai },
                  ...(found
                    ? [
                        {
                          p: ["The cause was found", ref(found)],
                          bullet: true,
                          ai,
                        },
                      ]
                    : []),
                  ...fixes.map((e) => ({
                    p: [e.body.replace(/\.$/, ""), ref(e)],
                    bullet: true,
                    ai,
                  })),
                ],
                rootCauses: [
                  { p: [k.cause, ...(found ? [ref(found)] : [])], ai },
                  { p: [`Ruled out: ${k.not}`], ai },
                ],
                wentWell: [
                  { p: ["The alert came within minutes."], bullet: true },
                  {
                    p: ["One person led, and everybody knew who."],
                    bullet: true,
                  },
                ],
                wentPoorly: chance(0.8)
                  ? [
                      {
                        p: ["We followed a wrong idea for too long."],
                        bullet: true,
                      },
                      {
                        p: ["The status page was updated late."],
                        bullet: true,
                      },
                    ]
                  : [],
                actionItems: k.todo.map((x) => ({ p: [x], bullet: true })),
              }),
            });
            const recent = end > NOW - 45 * DAY;
            if (recent || chance(0.2))
              for (const section of (
                ["wentPoorly", "actionItems"] as const
              ).slice(0, int(1, 2))) {
                const st =
                    recent && chance(0.6)
                      ? "pending"
                      : pick(["accepted", "dismissed"] as const),
                  when = past(made.getTime() + HOUR);
                suggestions.push({
                  id: idAt(when.getTime()),
                  workspaceId: ws,
                  incidentId: id,
                  section,
                  text:
                    section === "wentPoorly"
                      ? `The first alert did not say which customers were affected [[evt:${detect.id}]].\n- It took a second person to find out.`
                      : `- ${k.todo[0]}\n- Practise this once with the whole team`,
                  status: st,
                  decidedByUserId: st === "pending" ? null : pick(crew),
                  decidedAt:
                    st === "pending" ? null : past(when.getTime() + HOUR),
                  createdByAgentId: claude.id,
                  createdAt: when,
                  updatedAt: when,
                });
              }
          }
        }
      });
      const inBatches = async <T>(
        rows: T[],
        insert: (batch: T[]) => PromiseLike<unknown>,
      ) => {
        for (let i = 0; i < rows.length; i += 200)
          await insert(rows.slice(i, i + 200));
      };
      await inBatches(incidents, (b) => tx.insert(s.incidents).values(b));
      await inBatches(events, (b) => tx.insert(s.timelineEvents).values(b));
      await inBatches(findings, (b) => tx.insert(s.findings).values(b));
      await inBatches(todos, (b) => tx.insert(s.actionItems).values(b));
      await inBatches(sols, (b) => tx.insert(s.solutions).values(b));
      await inBatches(uses, (b) => tx.insert(s.solutionUses).values(b));
      await inBatches(docs, (b) => tx.insert(s.documents).values(b));
      await inBatches(suggestions, (b) =>
        tx.insert(s.postmortemSuggestions).values(b),
      );
      console.log(
        `Filled workspace "${SLUG}" (/w/${SLUG}): ${incidents.length} incidents, ${events.length} timeline events, ${findings.length} findings, ${todos.length} action items, ${sols.length} solutions, ${docs.length} notes and postmortems.`,
      );
      console.log(
        `Log in as ${people.map((p) => p.email).join(", ")} with the password ${PASSWORD}`,
      );
    });
  } finally {
    await pool.end();
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof Mistake)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
