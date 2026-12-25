import vinextHandler from "vinext/server/fetch-handler";

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const FIREBASE_AUTH_ORIGIN = "https://acervo-vivo-ia.firebaseapp.com";

const SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://*.a.run.app https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.r2.cloudflarestorage.com https://huggingface.co https://*.hf.co https://raw.githubusercontent.com; frame-src https://*.firebaseapp.com https://accounts.google.com; media-src 'self' https://*.r2.cloudflarestorage.com;",
};

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) {
      headers.set(k, v);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(
    request: Request,
    env: Record<string, unknown>,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);

    // Proxy transparente para Firebase Auth popup/redirect no domínio customizado
    if (url.pathname.startsWith("/__/auth/") || url.pathname.startsWith("/__/firebase/")) {
      const upstreamUrl = new URL(`${url.pathname}${url.search}`, FIREBASE_AUTH_ORIGIN);
      const upstreamHeaders = new Headers(request.headers);
      upstreamHeaders.set("Host", "acervo-vivo-ia.firebaseapp.com");
      upstreamHeaders.set("X-Forwarded-Host", url.host);

      const hasBody = request.method !== "GET" && request.method !== "HEAD";
      const upstreamResponse = await fetch(upstreamUrl.toString(), {
        method: request.method,
        headers: upstreamHeaders,
        body: hasBody ? request.body : undefined,
        redirect: "manual",
      });

      const responseHeaders = new Headers(upstreamResponse.headers);
      responseHeaders.delete("x-frame-options");

      const location = responseHeaders.get("location");
      if (location && location.startsWith(FIREBASE_AUTH_ORIGIN)) {
        responseHeaders.set("location", `${url.origin}${location.slice(FIREBASE_AUTH_ORIGIN.length)}`);
      }

      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    }

    const response = await (
      vinextHandler as {
        fetch: (
          req: Request,
          envArg: Record<string, unknown>,
          ctxArg: WorkerExecutionContext
        ) => Promise<Response>;
      }
    ).fetch(request, env, ctx);
    return withSecurityHeaders(response);
  },
};
