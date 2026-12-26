import { DomainError } from "@/core/errors";
import { OAuthError } from "@/core/oauth";
import { siteUrl } from "./auth";
import { clientIp, respond } from "./http";

export const mcpUrl = () => `${siteUrl()}/mcp`;
export const openJson = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", "access-control-allow-origin": "*", ...headers } });

/** Answers in the format the OAuth standard asks for, and hides anything unexpected. */
export async function oauthRespond(req: Request, allow: (key: string) => Promise<boolean>, work: () => Promise<unknown>, status = 200): Promise<Response> {
  try {
    if (!(await allow(clientIp(req)))) return openJson({ error: "temporarily_unavailable", error_description: "Too many requests. Wait a minute." }, 429);
    return openJson(await work(), status);
  } catch (err) {
    if (err instanceof OAuthError) return openJson({ error: err.code, error_description: err.message }, err.code === "invalid_client" ? 401 : 400);
    if (err instanceof DomainError) return openJson({ error: "invalid_request", error_description: err.message }, 400);
    return respond(() => Promise.reject(err));
  }
}
