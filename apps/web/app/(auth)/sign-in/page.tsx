import { Suspense } from "react";
import { SignInForm } from "./sign-in-form";

// The form reads ?next= from the URL, so it renders inside a boundary.
export default function SignInPage() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
