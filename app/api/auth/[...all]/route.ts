import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/server/auth";
import { handle, readBodyBytes } from "@/lib/server/http";

const handlers = toNextJsHandler(auth);

export const GET = handlers.GET;

/**
 * Better Auth reads the body itself: cap it first (413 PAYLOAD_TOO_LARGE past 64 KB, like every other route),
 * then hand Better Auth the same bytes.
 * The request is rebuilt from plain values (URL, method, header pairs): on some Node versions (seen on Windows)
 * `new Request(request, …)` throws « Cannot read private member #state » because Next's request is not the
 * runtime's own Request class.
 */
export const POST = handle(async (request: Request) => {
  const body = await readBodyBytes(request);
  return handlers.POST(
    new Request(request.url, {
      method: request.method,
      headers: [...request.headers],
      body: body.byteLength ? body : null,
    }),
  );
});
