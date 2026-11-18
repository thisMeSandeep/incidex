import { getAuth } from "@incidex/core";

// Every /api/auth/* request (sign-up, sign-in, sign-out, OAuth callbacks) goes to Better Auth.
export function GET(request: Request) {
  return getAuth().handler(request);
}

export function POST(request: Request) {
  return getAuth().handler(request);
}
