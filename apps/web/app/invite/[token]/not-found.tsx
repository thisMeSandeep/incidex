import { LinkIcon } from "lucide-react";
import Link from "next/link";
import { AuthFrame, AuthHeading } from "@/components/auth-frame";
import { buttonVariants } from "@/components/ui/button";

export default function InviteNotFoundPage() {
  return (
    <AuthFrame>
      <AuthHeading icon={<LinkIcon />} title="This invite link doesn't work">
        It may have been copied incompletely, or replaced by a newer one. Open
        the link from the latest email, or ask for a new invite.
      </AuthHeading>
      <Link
        href="/home"
        className={`${buttonVariants({ variant: "outline" })} w-full`}
      >
        Go to Incidex
      </Link>
    </AuthFrame>
  );
}
