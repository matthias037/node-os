/**
 * La « connexion » OAuth du relais MCP de NØDE CAD, pour les clients qui l'exigent (le connecteur
 * personnalisé de claude.ai s'enregistre toujours : sans ces adresses, il tombait sur la page
 * d'inscription de NØDE OS et refusait l'adresse MCP).
 *
 * Elle n'identifie personne et ne protège rien de plus : l'autorisation est le jeton secret de
 * l'adresse MCP (`relais-mcp.ts`). L'enregistrement, l'accord et le jeton d'accès sont donc donnés
 * d'office, sans écran ni compte, et rien n'est gardé.
 *
 * ⚠️  L'accord renvoie vers l'adresse de retour du client : seules celles de Claude et d'un client
 *     local (boucle locale) sont admises, pour ne pas servir de redirection ouverte.
 */
import { urlPublique } from "@/lib/site-url";

export function origine(): string {
  return urlPublique();
}

export function metadonneesServeur() {
  const o = origine();
  return {
    issuer: o,
    authorization_endpoint: `${o}/api/cad/mcp/oauth/authorize`,
    token_endpoint: `${o}/api/cad/mcp/oauth/token`,
    registration_endpoint: `${o}/api/cad/mcp/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  };
}

export function retourAdmis(adresse: string): boolean {
  let u: URL;
  try {
    u = new URL(adresse);
  } catch {
    return false;
  }
  if (u.protocol === "https:" && /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/.test(u.hostname)) return true;
  if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]")) return true;
  return false;
}

export const ENTETES = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
