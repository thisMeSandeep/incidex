// Random secrets given to someone once (invite links, agent tokens). The database stores only
// the hash. Plain SHA-256 is enough, unlike for passwords: 32 random bytes cannot be guessed,
// so there is nothing for a slow hash to slow down.
import { createHash, randomBytes } from "node:crypto";

/** What the database stores instead of the secret. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A new random secret. 32 bytes: not guessable, and URL-safe in base64url. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}
