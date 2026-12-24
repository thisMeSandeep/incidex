import { Suspense } from "react";
import { AuthSkeleton } from "@/components/auth-frame";
import { SignUpForm } from "./sign-up-form";

// The form reads ?next= and ?email= from the URL, so it renders inside a boundary.
export default function SignUpPage() {
  return (
    <Suspense fallback={<AuthSkeleton title="Create your account" rows={5} />}>
      <SignUpForm />
    </Suspense>
  );
}
