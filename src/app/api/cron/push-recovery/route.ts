import { fail, handler, ok } from "@/lib/api";
import { executePushRecoveryCron } from "@/lib/push";

export const GET = handler(async (request: Request) => {
  const result = await executePushRecoveryCron(request.headers.get("authorization"));
  if (!result.authorized) {
    return fail("Unauthorized", 401);
  }
  return ok(result.summary);
});
