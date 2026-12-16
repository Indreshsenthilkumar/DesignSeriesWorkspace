import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

describe("Google OAuth redirect & error handling invariants", () => {
  const googleStartSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/auth/google/route.ts"),
    "utf8"
  );
  const googleCallbackSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/auth/callback/google/route.ts"),
    "utf8"
  );
  const loginFormSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/login/LoginForm.tsx"),
    "utf8"
  );

  it("sets google_oauth_state with HttpOnly, SameSite=Lax, and validates host header", () => {
    assert.match(googleStartSrc, /cookieJar\.set\("google_oauth_state"/);
    assert.match(googleStartSrc, /httpOnly:\s*true/);
    assert.match(googleStartSrc, /sameSite:\s*"lax"/);
    assert.match(googleStartSrc, /\^\[a-zA-Z0-9\.-\]\+\(:\\d\{1,5\}\)\?\$/);
  });

  it("handles missing cookie state (blocked cookies on iOS), cancelled OAuth, and missing code", () => {
    assert.match(googleCallbackSrc, /if\s*\(errorParam\)\s*\{\s*return NextResponse\.redirect\(`\$\{loginUrl\}\?error=google_cancelled`\)/);
    assert.match(googleCallbackSrc, /if\s*\(!code\)\s*\{\s*return NextResponse\.redirect\(`\$\{loginUrl\}\?error=missing_code`\)/);
    assert.match(googleCallbackSrc, /if\s*\(!state \|\| !savedState \|\| state !== savedState\)\s*\{\s*return NextResponse\.redirect\(`\$\{loginUrl\}\?error=invalid_state`\)/);
  });

  it("resets googleLoading on bfcache pageshow restore in LoginForm", () => {
    assert.match(loginFormSrc, /window\.addEventListener\("pageshow"/);
    assert.match(loginFormSrc, /event\.persisted/);
    assert.match(loginFormSrc, /setGoogleLoading\(false\)/);
  });
});
