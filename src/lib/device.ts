/**
 * Lightweight, safe User-Agent metadata extractor for security & session audits.
 * Never logs raw credentials, cookies, or tokens.
 */
export function parseUserAgent(userAgentHeader: string | null | undefined): {
  deviceType: string;
  browser: string;
  os: string;
  userAgent: string;
} {
  const ua = (userAgentHeader || "").trim().slice(0, 300);
  if (!ua) {
    return { deviceType: "Unknown", browser: "Unknown", os: "Unknown", userAgent: "" };
  }

  let deviceType = "Desktop";
  if (/ipad|tablet|playbook|silk/i.test(ua)) deviceType = "Tablet";
  else if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(ua)) deviceType = "Mobile";

  let os = "Other";
  if (/windows nt/i.test(ua)) os = "Windows";
  else if (/android/i.test(ua)) os = "Android";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  let browser = "Other";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = "Opera";
  else if (/chrome|crios/i.test(ua)) browser = "Chrome";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/safari/i.test(ua)) browser = "Safari";

  return { deviceType, browser, os, userAgent: ua };
}
