import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme";
import { Toaster } from "@/components/ui/sonner";
import { SIDEBAR_SCRIPT } from "@/lib/sidebar-script";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Incidex",
  description: "Real-time incident workspace for humans and AI agents",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // Two scripts change it before React starts: the theme's (components/theme.tsx) and the
      // sidebar's.
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased md:overscroll-y-none`}
    >
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: our own constant, no input
          dangerouslySetInnerHTML={{ __html: SIDEBAR_SCRIPT }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
