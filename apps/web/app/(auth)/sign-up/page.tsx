import { Suspense } from "react";
import { SignUpForm } from "./sign-up-form";

// The form reads ?next= and ?email= from the URL, so it renders inside a boundary.
export default function SignUpPage() {
  return (
    <Suspense>
      <SignUpForm />
    </Suspense>
  );
}
