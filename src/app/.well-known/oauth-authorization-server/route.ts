import { siteUrl } from "@/server/auth";
import { openJson } from "@/server/oauth";

export const dynamic = "force-dynamic";

export const GET = () => {
  const site = siteUrl();
  return openJson({
    issuer: site, authorization_endpoint: `${site}/oauth/authorize`, token_endpoint: `${site}/oauth/token`, registration_endpoint: `${site}/oauth/register`,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["look", "order"], authorization_response_iss_parameter_supported: true,
  });
};
