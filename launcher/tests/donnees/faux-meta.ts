import { createHmac } from "node:crypto";

import type { Transport } from "@/lib/connecteurs/whatsapp/api";

/**
 * Un faux Meta, en mémoire, derrière les mêmes adresses que le vrai : UN compte
 * WhatsApp Business, UN numéro expéditeur, ses modèles de message.
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE LE VRAI RÉPOND AINSI. Il dit ce que nous avons
 *     compris de la documentation de Meta (relevée le 08/10/2026), et sert à
 *     éprouver NOTRE logique : la forme d'un envoi, ce qu'on fait d'un refus, le
 *     plafond, la réception signée. Ce que le vrai fait se constate sur un vrai
 *     téléphone (`ops/WHATSAPP.md`).
 *
 * Il LIT ce qu'il reçoit comme le ferait le service, par un lecteur qui ne
 * partage rien avec le code qui l'a écrit : un numéro sans « + », un emplacement
 * oublié, un retour à la ligne dans une valeur, un modèle non approuvé y sont
 * refusés — avec le code d'erreur que la documentation leur donne.
 */

export const META = {
  numeroId: "106540352242922",
  compteId: "102290129340398",
  jeton: "EAAJB0000000000000000000000000000000000jeton",
  secret: "0123456789abcdef0123456789abcdef",
  verification: "mot-convenu-de-seize-signes",
  /** Le numéro, tel que Meta l'affiche. */
  affiche: "+33 7 56 00 00 00",
} as const;

export const REGLAGES_META = {
  WHATSAPP_PHONE_NUMBER_ID: META.numeroId,
  WHATSAPP_BUSINESS_ACCOUNT_ID: META.compteId,
  WHATSAPP_ACCESS_TOKEN: META.jeton,
  WHATSAPP_APP_SECRET: META.secret,
  WHATSAPP_VERIFY_TOKEN: META.verification,
} as const;

export interface ModeleTenu {
  nom: string;
  langue: string;
  categorie: string;
  etat: "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" | "DISABLED";
  emplacements: string[];
}

export interface MessageParti {
  wamid: string;
  /** Le numéro, sans « + » — ou `null` quand l'envoi visait un identifiant WhatsApp. */
  tel: string | null;
  identifiant: string | null;
  genre: "template" | "text";
  modele: string | null;
  /** Les valeurs des emplacements, par nom. */
  valeurs: Record<string, string>;
  texte: string | null;
  apercu: boolean | null;
}

const erreur = (statut: number, code: number, message: string) => ({
  statut,
  corps: JSON.stringify({ error: { message, type: "OAuthException", code, fbtrace_id: "AbCdEf" } }),
});

/** Ce que Meta refuse dans la valeur d'un emplacement : retour à la ligne, tabulation, quatre espaces de suite. */
const VALEUR_REFUSEE = /[\n\r\t]| {4,}/;

export function fauxMeta() {
  const modeles = new Map<string, ModeleTenu>();
  const partis: MessageParti[] = [];
  const appels: Array<{ methode: string; url: string; enTetes: Record<string, string>; corps: unknown; redirection: string }> = [];
  /** Les refus programmés pour les prochains envois, dans l'ordre. */
  const refusPrevus: Array<{ statut: number; code: number } | "panne" | "delai" | "sans_identifiant"> = [];
  let compteur = 0;

  const repondre = (statut: number, corps: string, attente: string | null = null) => ({
    status: statut,
    headers: { get: (nom: string) => (nom.toLowerCase() === "retry-after" ? attente : null) },
    text: async () => corps,
  });

  const transport: Transport = async (url, init) => {
    const adresse = new URL(url);
    let corps: unknown = undefined;
    if (init.body !== undefined) corps = JSON.parse(init.body);
    appels.push({ methode: init.method, url, enTetes: init.headers, corps, redirection: init.redirect });

    if (adresse.origin !== "https://graph.facebook.com") throw new Error(`faux Meta : hôte inattendu ${adresse.origin}`);
    if (init.headers.Authorization !== `Bearer ${META.jeton}`) {
      const r = erreur(401, 190, "Error validating access token");
      return repondre(r.statut, r.corps);
    }

    const segments = adresse.pathname.split("/").filter(Boolean);
    if (!/^v\d+\.\d+$/.test(segments[0] ?? "")) throw new Error("faux Meta : version absente de l'adresse");
    const [, noeud, arete] = segments;

    // ── Le numéro expéditeur ────────────────────────────────────────────────
    if (init.method === "GET" && noeud === META.numeroId && !arete) {
      const champs = adresse.searchParams.get("fields");
      const tout: Record<string, string> = {
        verified_name: "NODE OS",
        display_phone_number: META.affiche,
        id: META.numeroId,
        quality_rating: "GREEN",
        code_verification_status: "VERIFIED",
      };
      if (!champs) return repondre(200, JSON.stringify(tout));
      const demandes = champs.split(",");
      const inconnu = demandes.find((c) => !(c in tout) && !["name_status", "status", "throughput"].includes(c));
      if (inconnu) {
        const r = erreur(400, 100, `(#100) Tried accessing nonexisting field (${inconnu})`);
        return repondre(r.statut, r.corps);
      }
      return repondre(200, JSON.stringify(Object.fromEntries(demandes.filter((c) => c in tout).map((c) => [c, tout[c]]))));
    }

    // ── Les modèles ─────────────────────────────────────────────────────────
    if (noeud === META.compteId && arete === "message_templates") {
      if (init.method === "GET") {
        return repondre(
          200,
          JSON.stringify({
            data: [...modeles.values()].map((m, i) => ({ name: m.nom, status: m.etat, category: m.categorie.toUpperCase(), language: m.langue, id: String(900 + i) })),
          }),
        );
      }
      const d = corps as {
        name?: unknown;
        language?: unknown;
        category?: unknown;
        parameter_format?: unknown;
        components?: Array<{ type?: string; text?: string; example?: { body_text_named_params?: Array<{ param_name?: string; example?: string }> } }>;
      };
      const nom = typeof d.name === "string" ? d.name : "";
      const corpsDuModele = d.components?.find((c) => c.type === "body");
      const pied = d.components?.find((c) => c.type === "footer");
      const texte = corpsDuModele?.text ?? "";
      const cites = [...texte.matchAll(/\{\{([a-z0-9_]+)\}\}/g)].map((m) => m[1]);
      const exemples = new Map((corpsDuModele?.example?.body_text_named_params ?? []).map((e) => [e.param_name, e.example]));
      const refuse = (message: string, sousCode = 0) => {
        const r = { statut: 400, corps: JSON.stringify({ error: { message, type: "OAuthException", code: 100, error_subcode: sousCode } }) };
        return repondre(r.statut, r.corps);
      };
      if (!/^[a-z0-9_]{1,512}$/.test(nom)) return refuse("Invalid template name");
      if (modeles.has(nom)) return refuse("Template name already exists");
      if (typeof d.language !== "string" || !d.language) return refuse("Invalid language");
      if (!["utility", "marketing", "authentication"].includes(String(d.category))) return refuse("Invalid category");
      if (d.parameter_format !== "named") return refuse("Invalid parameter format");
      if (!texte || texte.length > 1024) return refuse("Body text is missing or too long");
      if (/\n{3,}/.test(texte)) return refuse("Too many consecutive newlines");
      // Un emplacement ne peut être ni le premier ni le dernier mot du corps.
      if (/^\s*\{\{/.test(texte) || /\}\}\s*$/.test(texte)) return refuse("Variables can't be at the start or end of the template", 2388299);
      if (cites.length === 0 || cites.some((c) => !exemples.get(c))) return refuse("Each variable needs an example");
      if (new Set(cites).size !== cites.length) return refuse("Duplicate variable");
      // Trop d'emplacements pour si peu de texte fixe. ⚠️  Meta ne publie pas son seuil : celui-ci (deux mots fixes
      //     par emplacement, plus un) est une approximation prudente, pas sa règle.
      const motsFixes = texte.replace(/\{\{[a-z0-9_]+\}\}/g, " ").split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m)).length;
      if (motsFixes < 2 * cites.length + 1) return refuse("Too many variables for the length of the template", 2388293);
      if (pied && (typeof pied.text !== "string" || pied.text.length > 60 || /\{\{/.test(pied.text))) return refuse("Invalid footer");
      modeles.set(nom, { nom, langue: d.language, categorie: String(d.category), etat: "PENDING", emplacements: cites });
      return repondre(200, JSON.stringify({ id: String(900 + modeles.size), status: "PENDING", category: String(d.category).toUpperCase() }));
    }

    // ── L'envoi ─────────────────────────────────────────────────────────────
    if (init.method === "POST" && noeud === META.numeroId && arete === "messages") {
      const prevu = refusPrevus.shift();
      if (prevu === "panne") throw new TypeError("fetch failed");
      if (prevu === "delai") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      if (prevu && prevu !== "sans_identifiant") {
        const r = erreur(prevu.statut, prevu.code, `(#${prevu.code}) refus programmé`);
        return repondre(r.statut, r.corps, prevu.statut === 429 ? "30" : null);
      }

      const m = corps as {
        messaging_product?: string;
        recipient_type?: string;
        to?: unknown;
        recipient?: unknown;
        type?: string;
        template?: { name?: string; language?: { code?: string }; components?: Array<{ type?: string; parameters?: Array<{ type?: string; parameter_name?: string; text?: unknown }> }> };
        text?: { preview_url?: unknown; body?: unknown };
      };
      const invalide = (message: string, code = 100) => {
        const r = erreur(400, code, message);
        return repondre(r.statut, r.corps);
      };
      if (m.messaging_product !== "whatsapp") return invalide("messaging_product is required");
      const aTel = typeof m.to === "string";
      const aId = typeof m.recipient === "string" && m.recipient !== "";
      if (aTel === aId) return invalide("Exactly one of 'to' and 'recipient' is expected");
      // Le « + » et l'indicatif : sans eux, le numéro est refusé ici (le vrai devinerait le pays).
      if (aTel && !/^\+\d{8,15}$/.test(m.to as string)) return invalide("Invalid phone number", 131009);

      let enregistre: MessageParti;
      if (m.type === "template") {
        const modele = modeles.get(m.template?.name ?? "");
        if (!modele || modele.langue !== m.template?.language?.code) return invalide("Template name does not exist in the translation", 132001);
        if (modele.etat === "PAUSED") return invalide("Template is paused", 132015);
        if (modele.etat === "DISABLED") return invalide("Template is disabled", 132016);
        if (modele.etat !== "APPROVED") return invalide("Template is not approved", 132001);
        const parametres = m.template?.components?.find((c) => c.type === "body")?.parameters ?? [];
        const valeurs: Record<string, string> = {};
        for (const p of parametres) {
          if (p.type !== "text" || typeof p.parameter_name !== "string" || typeof p.text !== "string") return invalide("Parameter format does not match", 132012);
          if (p.text === "" || VALEUR_REFUSEE.test(p.text)) return invalide("Param text cannot have new-line/tab characters or more than 4 consecutive spaces", 132012);
          valeurs[p.parameter_name] = p.text;
        }
        if (Object.keys(valeurs).sort().join() !== [...modele.emplacements].sort().join()) return invalide("Number of parameters does not match", 132000);
        enregistre = { wamid: "", tel: aTel ? (m.to as string).slice(1) : null, identifiant: aId ? (m.recipient as string) : null, genre: "template", modele: modele.nom, valeurs, texte: null, apercu: null };
      } else if (m.type === "text") {
        if (typeof m.text?.body !== "string" || m.text.body === "" || m.text.body.length > 4096) return invalide("Text body is required");
        enregistre = { wamid: "", tel: aTel ? (m.to as string).slice(1) : null, identifiant: aId ? (m.recipient as string) : null, genre: "text", modele: null, valeurs: {}, texte: m.text.body, apercu: m.text.preview_url === true };
      } else return invalide("Unsupported message type", 131051);

      compteur++;
      enregistre.wamid = `wamid.HBgL${String(compteur).padStart(6, "0")}`;
      partis.push(enregistre);
      if (prevu === "sans_identifiant") return repondre(200, JSON.stringify({ messaging_product: "whatsapp", contacts: [], messages: [] }));
      return repondre(
        200,
        JSON.stringify({
          messaging_product: "whatsapp",
          contacts: [{ input: aTel ? m.to : m.recipient, wa_id: enregistre.tel ?? "" }],
          messages: [{ id: enregistre.wamid, message_status: "accepted" }],
        }),
      );
    }

    const r = erreur(404, 100, "Unsupported request");
    return repondre(r.statut, r.corps);
  };

  return {
    transport,
    appels,
    partis,
    modeles,
    /** Meta a relu le modèle : le voici dans cet état. */
    relire: (nom: string, etat: ModeleTenu["etat"], categorie?: string) => {
      const m = modeles.get(nom);
      if (m) Object.assign(m, { etat, ...(categorie ? { categorie } : {}) });
    },
    /** Programme les prochaines réponses à un envoi, dans l'ordre. */
    refusera: (...suite: Array<number | "panne" | "delai" | "sans_identifiant" | [number, number]>) =>
      void refusPrevus.push(
        ...suite.map((s) => (typeof s === "number" ? { statut: s === 4 || s === 80007 || s === 130429 ? 429 : s === 190 ? 401 : 400, code: s } : Array.isArray(s) ? { statut: s[0], code: s[1] } : s)),
      ),
    /** Les notifications parties par un modèle (celles que Meta facture). */
    notifications: () => partis.filter((p) => p.genre === "template"),
    /** Les réponses libres. */
    reponses: () => partis.filter((p) => p.genre === "text"),
  };
}

export type FauxMeta = ReturnType<typeof fauxMeta>;

// ─────────────────────────────────────────────────────────────────────────────
// Ce que Meta nous envoie
// ─────────────────────────────────────────────────────────────────────────────

/** Une notification telle que Meta l'écrit, pour NOTRE numéro (ou un autre, si on le dit). */
export function notificationDeMeta(o: {
  messages?: Array<Record<string, unknown>>;
  contacts?: Array<Record<string, unknown>>;
  statuses?: Array<Record<string, unknown>>;
  numeroId?: string;
  champ?: string;
  objet?: string;
}): Record<string, unknown> {
  return {
    object: o.objet ?? "whatsapp_business_account",
    entry: [
      {
        id: META.compteId,
        changes: [
          {
            field: o.champ ?? "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: META.affiche.replace(/\D/g, ""), phone_number_id: o.numeroId ?? META.numeroId },
              ...(o.contacts ? { contacts: o.contacts } : {}),
              ...(o.messages ? { messages: o.messages } : {}),
              ...(o.statuses ? { statuses: o.statuses } : {}),
            },
          },
        ],
      },
    ],
  };
}

/** Un message texte, tel que Meta le rapporte. */
export const messageTexte = (de: string, texte: string, id = `wamid.recu.${de}.${texte.length}`) => ({
  from: de,
  id,
  timestamp: "1791450000",
  type: "text",
  text: { body: texte },
});

/** Le corps d'une notification, en octets, et sa signature — calculée comme Meta la calcule. */
export function signer(notification: unknown, secret: string = META.secret): { octets: Uint8Array; signature: string } {
  const octets = new Uint8Array(Buffer.from(JSON.stringify(notification), "utf8"));
  return { octets, signature: `sha256=${createHmac("sha256", secret).update(octets).digest("hex")}` };
}
