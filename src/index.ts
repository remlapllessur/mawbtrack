import { EmailMessage } from 'cloudflare:email';

export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;
  SEND_EMAIL?: SendEmail;
}

const SUPPORT_FROM = 'support@mawbtrack.com';
const SUPPORT_TO = 'labremlap@gmail.com';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

function sanitizeHeader(value: string): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function buildMimeMessage(opts: {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  bodyText: string;
}): string {
  const msgId = `<${crypto.randomUUID()}@mawbtrack.com>`;
  const headers = [
    `From: MAWBTrack <${opts.from}>`,
    `To: <${opts.to}>`,
    ...(opts.replyTo ? [`Reply-To: ${sanitizeHeader(opts.replyTo)}`] : []),
    `Subject: ${sanitizeHeader(opts.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${msgId}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${opts.bodyText.replace(/\r?\n/g, '\r\n')}\r\n`;
}

async function sendSupportEmail(
  env: Env,
  subject: string,
  bodyText: string,
  replyTo?: string
): Promise<{ sent: boolean; error?: string }> {
  if (!env.SEND_EMAIL) {
    return { sent: false, error: 'SEND_EMAIL binding unavailable' };
  }
  try {
    const raw = buildMimeMessage({
      from: SUPPORT_FROM,
      to: SUPPORT_TO,
      replyTo,
      subject,
      bodyText,
    });
    const msg = new EmailMessage(SUPPORT_FROM, SUPPORT_TO, raw);
    await env.SEND_EMAIL.send(msg);
    return { sent: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ event: 'email_send_failed', subject, error: errMsg }));
    return { sent: false, error: errMsg };
  }
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Health check endpoint
    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        service: 'mawbtrack',
        brand: 'MAWBTrack',
        domain: url.hostname,
        supportEmail: SUPPORT_FROM,
        hasDb: Boolean(env.DB),
        hasEmail: Boolean(env.SEND_EMAIL),
        timestamp: new Date().toISOString(),
      });
    }

    // Pro waitlist signup endpoint -> D1 + email to support@mawbtrack.com
    if (url.pathname === '/api/waitlist' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { email?: string; role?: string };
        const email = (body.email ?? '').trim().toLowerCase();
        const role = (body.role ?? 'unspecified').trim().slice(0, 80);
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return jsonResponse({ ok: false, error: 'Please enter a valid work email address.' }, 400);
        }

        let saved = false;
        if (env.DB) {
          await env.DB.prepare('INSERT INTO waitlist_signups (email, role) VALUES (?, ?)')
            .bind(email, role)
            .run();
          saved = true;
        }

        const emailRes = await sendSupportEmail(
          env,
          `[MAWBTrack Pro Waitlist] ${email}`,
          [
            'New MAWBTrack Pro Waitlist Signup',
            '--------------------------------',
            `Email: ${email}`,
            `Role:  ${role}`,
            `Host:  ${url.hostname}`,
            `Time:  ${new Date().toISOString()}`,
          ].join('\n'),
          email
        );

        console.log(
          JSON.stringify({
            event: 'pro_waitlist_signup',
            email,
            role,
            saved,
            emailed: emailRes.sent,
            emailError: emailRes.error,
            ts: new Date().toISOString(),
          })
        );

        return jsonResponse({
          ok: true,
          saved,
          emailed: emailRes.sent,
          message: `You're on the MAWBTrack Pro waitlist! Your request has been recorded and sent to ${SUPPORT_FROM}.`,
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid request payload.' }, 400);
      }
    }

    // Carrier request / broken link / sponsorship feedback -> D1 + email to support@mawbtrack.com
    if (url.pathname === '/api/feedback' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          topic?: string;
          reference?: string;
          details?: string;
        };
        const topic = (body.topic ?? 'General Feedback').trim().slice(0, 100);
        const reference = (body.reference ?? '').trim().slice(0, 140);
        const details = (body.details ?? '').trim().slice(0, 2000);
        if (!details || details.length < 4) {
          return jsonResponse({ ok: false, error: 'Please include brief details so we can help.' }, 400);
        }

        let saved = false;
        if (env.DB) {
          await env.DB.prepare('INSERT INTO feedback_messages (topic, reference, details) VALUES (?, ?, ?)')
            .bind(topic, reference, details)
            .run();
          saved = true;
        }

        const emailRes = await sendSupportEmail(
          env,
          `[MAWBTrack ${topic}]${reference ? ' ' + reference : ''}`,
          [
            `New MAWBTrack Message (${topic})`,
            '--------------------------------',
            `Topic:     ${topic}`,
            `Reference: ${reference || '(none)'}`,
            `Host:      ${url.hostname}`,
            `Time:      ${new Date().toISOString()}`,
            '',
            'Details:',
            details,
          ].join('\n')
        );

        console.log(
          JSON.stringify({
            event: 'user_feedback',
            topic,
            reference,
            saved,
            emailed: emailRes.sent,
            emailError: emailRes.error,
            ts: new Date().toISOString(),
          })
        );

        return jsonResponse({
          ok: true,
          saved,
          emailed: emailRes.sent,
          message: `Message sent to ${SUPPORT_FROM} — thank you!`,
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid request payload.' }, 400);
      }
    }

    // Static asset serving with security headers
    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      headers.set(k, v);
    }
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  },
} satisfies ExportedHandler<Env>;
