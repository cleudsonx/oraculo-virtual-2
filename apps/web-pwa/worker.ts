import vinextHandler from "vinext/server/fetch-handler";

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const FIREBASE_AUTH_ORIGIN = "https://acervo-vivo-ia.firebaseapp.com";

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

    return (
      vinextHandler as {
        fetch: (
          req: Request,
          envArg: Record<string, unknown>,
          ctxArg: WorkerExecutionContext
        ) => Promise<Response>;
      }
    ).fetch(request, env, ctx);
  },
};
