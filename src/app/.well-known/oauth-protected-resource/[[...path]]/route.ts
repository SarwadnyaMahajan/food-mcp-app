import { siteUrl } from "@/server/auth";
import { mcpUrl, openJson } from "@/server/oauth";

export const dynamic = "force-dynamic";

/** Tells an assistant which server signs people in for /mcp. */
export const GET = () => openJson({ resource: mcpUrl(), authorization_servers: [siteUrl()], scopes_supported: ["look", "order"], bearer_methods_supported: ["header"], resource_name: "Twiggy Genie" });
