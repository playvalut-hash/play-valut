/**
 * Promotion email sender — pluggable, fail-soft (2026-12-26).
 *
 * Provider order:
 *   1. Resend  (RESEND_API_KEY + EMAIL_FROM) — plain fetch, no SDK.
 *   2. SMTP    (SMTP_HOST/PORT/USER/PASS + EMAIL_FROM) — minimal
 *      node:net/tls client (implicit TLS or STARTTLS, AUTH LOGIN).
 *   3. Neither → a clear "not configured" result; queued email simply
 *      waits in promotion_recipients until a provider is set.
 *
 * Server-only. Never throws to the caller.
 */

import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string;
}

export interface EmailResult {
  ok: boolean;
  error: string | null;
  provider: "resend" | "smtp" | null;
}

export function emailProvider(): "resend" | "smtp" | null {
  if (process.env.RESEND_API_KEY) return "resend";
  if (process.env.SMTP_HOST) return "smtp";
  return null;
}

export const EMAIL_NOT_CONFIGURED =
  "Email provider is not configured. Set RESEND_API_KEY (and EMAIL_FROM) " +
  "or SMTP_HOST/SMTP_USER/SMTP_PASS in Vercel, then process the queue again. " +
  "Queued emails are kept, nothing is lost.";

function fromAddress(): string {
  return process.env.EMAIL_FROM || "PlayVault <onboarding@resend.dev>";
}

async function sendViaResend(mail: OutgoingEmail): Promise<EmailResult> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress(),
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: {
          "List-Unsubscribe": `<${mail.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return {
        ok: false,
        provider: "resend",
        error: `Resend returned ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
      };
    }
    return { ok: true, provider: "resend", error: null };
  } catch (e) {
    return {
      ok: false,
      provider: "resend",
      error: e instanceof Error ? e.message : "Resend send failed",
    };
  }
}

/* ── Minimal SMTP client ───────────────────────────────────────────────
 * Enough for standard providers: greeting, EHLO, optional STARTTLS,
 * AUTH LOGIN, one message, QUIT. Implicit TLS when SMTP_SECURE=true
 * or port 465. */

function smtpMessage(mail: OutgoingEmail, from: string): string {
  const boundary = `pv-${Date.now().toString(36)}`;
  const headers = [
    `From: ${from}`,
    `To: ${mail.to}`,
    `Subject: ${mail.subject.replace(/[\r\n]/g, " ")}`,
    "MIME-Version: 1.0",
    `List-Unsubscribe: <${mail.unsubscribeUrl}>`,
    "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const dotStuff = (s: string) => s.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
  return [
    ...headers,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    "",
    dotStuff(mail.text),
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    "",
    dotStuff(mail.html),
    `--${boundary}--`,
    ".",
  ].join("\r\n");
}

class SmtpSession {
  private buf = "";
  private waiters: Array<(line: string) => void> = [];

  constructor(private socket: Socket) {
    socket.on("data", (chunk: Buffer) => {
      this.buf += chunk.toString("utf8");
      this.pump();
    });
  }

  private pump() {
    // A reply ends with "NNN " (space) on its last line; "NNN-" continues.
    for (;;) {
      const lines = this.buf.split("\r\n");
      const doneIdx = lines.findIndex((l) => /^\d{3} /.test(l));
      if (doneIdx === -1 || this.waiters.length === 0) return;
      const reply = lines.slice(0, doneIdx + 1).join("\n");
      this.buf = lines.slice(doneIdx + 1).join("\r\n");
      this.waiters.shift()!(reply);
    }
  }

  read(): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("SMTP timeout")), 20_000);
      this.waiters.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
      this.pump();
    });
  }

  async cmd(line: string, expect: number[]): Promise<string> {
    this.socket.write(`${line}\r\n`);
    const reply = await this.read();
    const code = Number(reply.slice(0, 3));
    if (!expect.includes(code)) {
      throw new Error(`SMTP ${line.split(" ")[0]} failed: ${reply.slice(0, 160)}`);
    }
    return reply;
  }
}

async function sendViaSmtp(mail: OutgoingEmail): Promise<EmailResult> {
  const host = process.env.SMTP_HOST!;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = fromAddress();
  const fromAddr = /<([^>]+)>/.exec(from)?.[1] ?? from;

  let socket: Socket = secure
    ? tlsConnect({ host, port, servername: host })
    : netConnect({ host, port });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once(secure ? "secureConnect" : "connect", resolve);
      socket.once("error", reject);
    });
    let session = new SmtpSession(socket);
    await session.read(); // greeting
    await session.cmd(`EHLO playvault`, [250]);
    if (!secure) {
      await session.cmd("STARTTLS", [220]);
      socket = tlsConnect({ socket, servername: host });
      await new Promise<void>((resolve, reject) => {
        socket.once("secureConnect", resolve);
        socket.once("error", reject);
      });
      session = new SmtpSession(socket);
      await session.cmd(`EHLO playvault`, [250]);
    }
    if (user && pass) {
      await session.cmd("AUTH LOGIN", [334]);
      await session.cmd(Buffer.from(user).toString("base64"), [334]);
      await session.cmd(Buffer.from(pass).toString("base64"), [235]);
    }
    await session.cmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await session.cmd(`RCPT TO:<${mail.to}>`, [250, 251]);
    await session.cmd("DATA", [354]);
    socket.write(`${smtpMessage(mail, from)}\r\n`);
    const done = await session.read();
    if (!done.startsWith("250")) {
      throw new Error(`SMTP DATA failed: ${done.slice(0, 160)}`);
    }
    await session.cmd("QUIT", [221]).catch(() => "");
    return { ok: true, provider: "smtp", error: null };
  } catch (e) {
    return {
      ok: false,
      provider: "smtp",
      error: e instanceof Error ? e.message : "SMTP send failed",
    };
  } finally {
    socket.destroy();
  }
}

export async function sendEmail(mail: OutgoingEmail): Promise<EmailResult> {
  const provider = emailProvider();
  if (provider === "resend") return sendViaResend(mail);
  if (provider === "smtp") return sendViaSmtp(mail);
  return { ok: false, provider: null, error: EMAIL_NOT_CONFIGURED };
}
