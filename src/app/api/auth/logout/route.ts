import { audit, handler, ok } from "@/lib/api";
import { destroySession, readSession } from "@/lib/auth";
import { parseUserAgent } from "@/lib/device";

export const POST = handler(async (request: Request) => {
  const session = await readSession();
  await destroySession();
  if (session) {
    await audit(session.sub, "LOGOUT", "User", session.sub, {
      ...parseUserAgent(request.headers.get("user-agent")),
    });
  }
  return ok({ signedOut: true });
});
