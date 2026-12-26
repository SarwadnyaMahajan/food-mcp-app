import { z } from "zod";
import { DomainError } from "@/core/errors";
import { issueCode, OAuthError } from "@/core/oauth";
import { getDb } from "@/db/client";
import { siteUrl } from "@/server/auth";
import { readJson, respond } from "@/server/http";
import { mcpUrl } from "@/server/oauth";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";
const text = z.string().max(600).optional();
const Body = z.object({ read_only: z.boolean(), client_id: text, redirect_uri: text, response_type: text, code_challenge: text, code_challenge_method: text, resource: text, state: z.string().max(2_000).optional() });

/** The button on the consent page. Only our own page, with a signed-in person, may press it. */
export const POST = (req: Request) =>
  respond(async () => {
    const { userId } = await requireCaller(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "That request is not valid.");
    const { read_only, state, ...query } = body.data;
    try {
      const { code, redirectUri } = await issueCode(await getDb(), userId, query, read_only, mcpUrl());
      const to = new URL(redirectUri);
      to.searchParams.set("code", code);
      if (state) to.searchParams.set("state", state);
      to.searchParams.set("iss", siteUrl());
      return { to: to.href };
    } catch (err) {
      if (err instanceof OAuthError) throw new DomainError("INVALID_INPUT", err.message);
      throw err;
    }
  });
