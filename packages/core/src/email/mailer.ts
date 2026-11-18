import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { Resend } from "resend";
import { emailEnv } from "../env";

export interface Email {
  to: string;
  subject: string;
  react: ReactElement;
}

export interface SentEmail {
  to: string;
  subject: string;
  text: string;
}

interface Mailer {
  send(email: Email): Promise<void>;
}

/** Emails "sent" without Resend configured. Tests read it; dev prints each one. */
export const devOutbox: SentEmail[] = [];

const devMailer: Mailer = {
  async send({ to, subject, react }) {
    const text = await render(react, { plainText: true });
    devOutbox.push({ to, subject, text });
    if (process.env.NODE_ENV !== "test") {
      console.info(
        `\n--- email (RESEND_API_KEY not set, not sent) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n---\n`,
      );
    }
  },
};

function resendMailer(apiKey: string, from: string): Mailer {
  const resend = new Resend(apiKey);
  return {
    async send({ to, subject, react }) {
      const [html, text] = await Promise.all([
        render(react),
        render(react, { plainText: true }),
      ]);
      const { error } = await resend.emails.send({
        from,
        to,
        subject,
        html,
        text,
      });
      if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
    },
  };
}

let mailer: Mailer | undefined;

function getMailer(): Mailer {
  if (!mailer) {
    const { RESEND_API_KEY, EMAIL_FROM } = emailEnv();
    // Tests never send real email, even when .env has a Resend key.
    mailer =
      process.env.NODE_ENV !== "test" && RESEND_API_KEY && EMAIL_FROM
        ? resendMailer(RESEND_API_KEY, EMAIL_FROM)
        : devMailer;
  }
  return mailer;
}

export function sendEmail(email: Email): Promise<void> {
  return getMailer().send(email);
}
