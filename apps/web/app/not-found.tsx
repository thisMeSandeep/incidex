import { SearchXIcon } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { Problem, ProblemPage } from "@/components/problem";
import { buttonVariants } from "@/components/ui/button";

/**
 * No such address, or a workspace this person is not in: the same words for both, so the page
 * does not reveal which workspaces exist. Next.js sends this file with every page: keep it small.
 */
export default function NotFoundPage() {
  return (
    <ProblemPage logo={<Logo className="h-6" />}>
      <Problem
        icon={<SearchXIcon aria-hidden="true" />}
        title="Page not found"
        actions={
          <Link href="/home" className={buttonVariants()}>
            Go to your workspace
          </Link>
        }
      >
        <p>
          The link may be wrong, or it leads to a workspace you are not a member
          of. If someone sent it to you, ask them to invite you.
        </p>
      </Problem>
    </ProblemPage>
  );
}
