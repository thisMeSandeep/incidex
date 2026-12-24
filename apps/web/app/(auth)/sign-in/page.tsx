import { Suspense } from "react";
import { AuthSkeleton } from "@/components/auth-frame";
import { SignInForm } from "./sign-in-form";

// The form reads ?next= from the URL, so it renders inside a boundary.
export default function SignInPage() {
  return (
    <Suspense fallback={<AuthSkeleton title="Log in to Incidex" rows={4} />}>
      <SignInForm />
    </Suspense>
  );
}
