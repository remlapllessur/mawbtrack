export interface Env {
  ASSETS: Fetcher;
}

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

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Health check endpoint
    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        service: 'air-multimodaltrack',
        domain: 'air.multimodaltrack.com',
        timestamp: new Date().toISOString(),
      });
    }

    // Pro waitlist signup endpoint (structured log for Cloudflare Workers Logs; ready for D1/KV)
    if (url.pathname === '/api/waitlist' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { email?: string; role?: string; volume?: string };
        const email = (body.email ?? '').trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return jsonResponse({ ok: false, error: 'Please enter a valid work email address.' }, 400);
        }
        console.log(
          JSON.stringify({
            event: 'pro_waitlist_signup',
            email,
            role: (body.role ?? 'unspecified').slice(0, 64),
            volume: (body.volume ?? 'unspecified').slice(0, 32),
            ts: new Date().toISOString(),
          })
        );
        return jsonResponse({
          ok: true,
          message: 'You are on the AirTrack Pro early-access list. We will email you before launch.',
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid request payload.' }, 400);
      }
    }

    // Carrier / feedback submission endpoint
    if (url.pathname === '/api/feedback' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          topic?: string;
          reference?: string;
          details?: string;
        };
        const details = (body.details ?? '').trim();
        if (!details || details.length < 4) {
          return jsonResponse({ ok: false, error: 'Please include brief details so we can help.' }, 400);
        }
        console.log(
          JSON.stringify({
            event: 'user_feedback',
            topic: (body.topic ?? 'general').slice(0, 80),
            reference: (body.reference ?? '').slice(0, 120),
            details: details.slice(0, 1500),
            ts: new Date().toISOString(),
          })
        );
        return jsonResponse({ ok: true, message: 'Feedback logged. Thank you for helping keep carrier links sharp.' });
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
