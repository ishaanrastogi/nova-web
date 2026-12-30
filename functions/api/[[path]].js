// Cloudflare Pages: NOVA's backend at /api/*, on the same site as the app (keys never reach the phone).
import worker from "../_worker.mjs";
export async function onRequest({ request, env }) {
  const u = new URL(request.url);
  u.pathname = u.pathname.replace(/^\/api/, "") || "/";
  return worker.fetch(new Request(u, request), { ...env, ALLOWED_ORIGIN: env.ALLOWED_ORIGIN || u.origin });
}
