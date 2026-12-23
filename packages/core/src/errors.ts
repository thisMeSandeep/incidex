// Typed errors thrown by services. Apps map them to HTTP statuses or form messages; the MCP
// server (phase 3) maps them to tool errors. Messages say what to fix.

export abstract class CoreError extends Error {
  abstract readonly code: string;
}

/** The thing does not exist, or the actor may not know it exists (another workspace). */
export class NotFound extends CoreError {
  readonly code = "NOT_FOUND";
  constructor(readonly entity: string) {
    super(`${entity} not found`);
  }
}

/** The caller did not prove who they are (a wrong or revoked agent token). */
export class Unauthenticated extends CoreError {
  readonly code = "UNAUTHENTICATED";
}

/** The actor is known and in the workspace, but their role does not allow this. */
export class Forbidden extends CoreError {
  readonly code = "FORBIDDEN";
}

/** The input failed its Zod schema. `fieldErrors` holds one message per field. */
export class ValidationFailed extends CoreError {
  readonly code = "VALIDATION_FAILED";
  constructor(readonly fieldErrors: Record<string, string>) {
    super(Object.values(fieldErrors).join("; ") || "Invalid input");
  }
}

/**
 * A service we depend on (email, the AI model) kept failing after retries. Nothing was changed, and the
 * same request can be sent again later.
 */
export class Unavailable extends CoreError {
  readonly code = "UNAVAILABLE";
}

/** The person has used up their allowance of something costly for now. Nothing was done. */
export class TooManyRequests extends CoreError {
  readonly code = "TOO_MANY_REQUESTS";
}

/** The request is valid but clashes with the current state (last admin, slug taken, ...). */
export class Conflict extends CoreError {
  readonly code = "CONFLICT";
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}
