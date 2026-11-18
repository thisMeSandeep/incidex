// Browser side of Better Auth: calls /api/auth/* on this origin. Holds no secrets.
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
