import { SearchXIcon } from "lucide-react";
import Link from "next/link";
import { Problem } from "@/components/problem";
import { buttonVariants } from "@/components/ui/button";

/** An incident or solution that is gone, or never was. The sidebar stays. */
export default function WorkspaceNotFoundPage() {
  return (
    <main>
      <Problem
        icon={<SearchXIcon aria-hidden="true" />}
        title="Not found"
        actions={
          <Link href="/home" className={buttonVariants({ variant: "outline" })}>
            Go to the overview
          </Link>
        }
      >
        <p>It may have been deleted, or the link was copied incompletely.</p>
      </Problem>
    </main>
  );
}
