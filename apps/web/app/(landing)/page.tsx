import { getSessionCookie } from "better-auth/cookies";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { Logo } from "@/components/logo";
import { Ring } from "@/components/ring";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";
import { AgentLogos } from "./agent-logos";
import { Agents } from "./agents";
import { LiveSample } from "./live-sample";
import { Questions } from "./questions";
import { Story } from "./story";
import { TwoTone } from "./two-tone";
import "./landing.css";

const title = "Incidex: one incident page for your team and its agents";
const description =
  "People and coding agents write one live timeline while they work on an incident, and the fix is saved for the next time it breaks.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, siteName: "Incidex", type: "website" },
};

const WIDTH = "mx-auto w-full max-w-[1280px] px-5 md:px-10";

/**
 * The landing page follows one incident (sample.ts). The logo's ring is behind the hero with the
 * product in its gap, cut off by the page; at the end it is whole, with the way in as its square.
 */
export default function LandingPage() {
  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <Header />
      <main id="content" tabIndex={-1} className="flex-1 outline-hidden">
        <Hero />
        {/* A sheet that goes over the hero. */}
        <div className="relative z-10 -mt-7 rounded-[28px] border-y bg-card lg:-mt-10 lg:rounded-[40px]">
          <section aria-labelledby="works-with" className="border-b">
            <div className={`${WIDTH} rise py-12 lg:py-14`}>
              <AgentLogos />
            </div>
          </section>
          <section
            id="how"
            aria-labelledby="how-title"
            className={`${WIDTH} scroll-mt-16 pt-20 pb-8 lg:pt-32 lg:pb-12`}
          >
            <div className="rise mb-12 flex flex-col gap-4 lg:mb-16">
              <TwoTone
                id="how-title"
                title="The record is written"
                rest="while you work"
              />
              <p className="max-w-[58ch] text-lg text-pretty text-muted-foreground">
                No one has to piece it together afterwards from chat, terminals
                and memory. This is the same incident, from the first log to the
                next time.
              </p>
            </div>
            <Story />
          </section>
          <section
            id="agents"
            aria-labelledby="agents-title"
            className={`${WIDTH} scroll-mt-16 py-16 lg:py-24`}
          >
            <Agents />
          </section>
          <section
            id="questions"
            aria-labelledby="questions-title"
            className={`${WIDTH} scroll-mt-16 pt-12 pb-20 lg:pt-16 lg:pb-32`}
          >
            <TwoTone
              id="questions-title"
              title="Before you sign up"
              rest="Five short answers"
              className="rise mb-10 lg:mb-14"
            />
            <Questions />
          </section>
        </div>
        <Closing />
      </main>
      <footer className={`${WIDTH} pb-12 lg:pb-16`}>
        <div className="grid gap-x-12 gap-y-12 border-t pt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pt-16">
          <div className="flex flex-col items-start gap-5">
            <Logo className="h-8" />
            <p className="max-w-[34ch] text-sm text-pretty text-muted-foreground">
              One live page for each incident, written by your team and its
              agents.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 text-sm">
            <FooterLinks name="On this page">
              <SectionLinks />
            </FooterLinks>
            <FooterLinks name="Your account">
              <ByLogin
                yes={
                  <Link href="/home" className={QUIET_LINK}>
                    Open workspace
                  </Link>
                }
                no={
                  <>
                    <Link href="/sign-up" className={QUIET_LINK}>
                      Create a workspace
                    </Link>
                    <Link href="/sign-in" className={QUIET_LINK}>
                      Log in
                    </Link>
                  </>
                }
              />
            </FooterLinks>
          </div>
        </div>
      </footer>
    </>
  );
}

function Header() {
  return (
    <header
      data-landing
      className="bar sticky top-0 z-20 border-b bg-background/80 backdrop-blur-lg"
    >
      <div className={`${WIDTH} flex h-16 items-center gap-4 md:gap-8`}>
        {/* On the narrowest phones only the symbol fits, which is as wide as it is high. */}
        <Link href="/" className="max-[380px]:w-5 max-[380px]:overflow-clip">
          <Logo className="h-5 sm:h-6" />
        </Link>
        <nav
          aria-label="Page"
          className="flex gap-6 text-sm text-muted-foreground max-md:hidden"
        >
          <SectionLinks />
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <ByLogin
            yes={
              <Link href="/home" className={buttonVariants()}>
                Open workspace
              </Link>
            }
            no={<LoggedOut />}
          />
        </div>
      </div>
    </header>
  );
}

const QUIET_LINK =
  "py-2 transition-colors duration-150 ease-quiet hover:text-foreground";

function FooterLinks({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <nav
      aria-label={name}
      className="flex flex-col items-start underline-offset-4 [&_a:hover]:underline"
    >
      <p aria-hidden="true" className="pb-1.5 text-muted-foreground">
        {name}
      </p>
      {children}
    </nav>
  );
}

function SectionLinks() {
  return [
    ["#how", "How it works"],
    ["#agents", "Agents"],
    ["#questions", "Questions"],
  ].map(([href, name]) => (
    <a key={href} href={href} className={QUIET_LINK}>
      {name}
    </a>
  ));
}

function LoggedOut() {
  return (
    <>
      <Link href="/sign-in" className={buttonVariants({ variant: "outline" })}>
        Log in
      </Link>
      <Link href="/sign-up" className={buttonVariants()}>
        Sign up
      </Link>
    </>
  );
}

/** What depends on being logged in. The rest of the page is static; only this waits for the
    request. */
function ByLogin({ yes, no }: { yes: ReactNode; no: ReactNode }) {
  return (
    <Suspense fallback={no}>
      <CheckCookie yes={yes} no={no} />
    </Suspense>
  );
}

/** Only whether there is a cookie, as in proxy.ts: /home checks it, and asks to log in if it is old. */
async function CheckCookie({ yes, no }: { yes: ReactNode; no: ReactNode }) {
  return getSessionCookie(await headers()) ? yes : no;
}

function Hero() {
  return (
    <section className="relative isolate overflow-clip">
      <div
        className={`${WIDTH} pt-12 pb-59 md:pt-16 md:pb-78 lg:pb-42 [--u:4.6vw] lg:[--u:26px] xl:[--u:30px]`}
      >
        <h1 className="max-w-[17ch] text-[42px] leading-[1.02] font-medium tracking-[-0.04em] text-balance sm:text-[60px] lg:text-[72px] xl:text-[80px]">
          Your team and its agents,{" "}
          <span className="text-muted-foreground">on the same incident</span>
        </h1>
        <div className="mt-6 grid gap-x-12 lg:mt-11 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="flex flex-col gap-7">
            <p className="max-w-[44ch] text-lg text-pretty text-muted-foreground">
              Incidex gives each incident one live page. People and coding
              agents write the same timeline while they work, and the fix is
              saved for the next time it breaks.
            </p>
            <Actions>
              <Link href="/sign-up" className={buttonVariants({ size: "lg" })}>
                Create a workspace
              </Link>
              <a
                href="#agents"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Connect an agent
              </a>
            </Actions>
          </div>
          <div className="relative max-lg:mt-14">
            {/* 3rem is the line under the window, taller on touch screens. Where the window takes the whole width, only
                the lower half shows: both its ends are on the line where the gap ends. */}
            <Ring className="drift max-lg:-bottom-[calc(19*var(--u)-2rem)] lg:-bottom-[calc(19*var(--u)-3rem)] max-lg:left-[calc(50%-16*var(--u))] max-lg:[clip-path:inset(50%_0_0)] lg:-left-[calc(19*var(--u))]" />
            <LiveSample />
          </div>
        </div>
      </div>
    </section>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2.5">{children}</div>;
}

function Closing() {
  return (
    <section
      aria-labelledby="closing-title"
      className="closing relative isolate overflow-clip"
    >
      <div
        className={`${WIDTH} pt-20 pb-20 [--u:4.6vw] lg:pt-24 lg:pb-24 lg:[--u:23px]`}
      >
        {/* As tall as the whole ring; the card sits in the ring's gap. */}
        <div className="relative max-lg:pb-[calc(16*var(--u))] lg:h-[calc(26*var(--u))]">
          <Ring className="turn max-lg:-bottom-[calc(3*var(--u))] max-lg:left-[calc(50%-16*var(--u))] max-lg:[clip-path:inset(50%_0_0)] lg:-top-[calc(3*var(--u))] lg:left-0 xl:left-[calc(4*var(--u))]" />
          <div className="rise flex flex-col items-start gap-5 rounded-[20px] border bg-card p-6 sm:p-8 lg:absolute lg:bottom-[calc(16*var(--u))] lg:left-[calc(19*var(--u))] lg:w-110 xl:left-[calc(23*var(--u))]">
            <div className="flex flex-col gap-2">
              <h2
                id="closing-title"
                className="text-[28px] leading-[1.1] font-medium tracking-[-0.03em] text-balance"
              >
                Keep the next fix
              </h2>
              <p className="text-base text-pretty text-muted-foreground">
                Create a workspace, invite your team and connect an agent. You
                can open the first incident right away.
              </p>
            </div>
            <Link href="/sign-up" className={buttonVariants({ size: "lg" })}>
              Create a workspace
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
