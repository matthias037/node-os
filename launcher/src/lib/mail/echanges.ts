/**
 * Les ÉCHANGES d'une fiche — piste, affaire, contact, client : les e-mails
 * reçus de ses adresses ou envoyés à elles, en plus de ceux que Frappe lui a
 * rattachés.
 *
 * ── Pourquoi les adresses ───────────────────────────────────────────────────
 *
 * Demande du propriétaire, le 15/10/2026 : « quand on clique sur une piste, a-t-on
 * le suivi des mails déjà échangés ? ». La fiche n'en montrait que les messages
 * RATTACHÉS (`reference_doctype` ou `Communication Link`) — or un message reçu
 * d'un client ne l'est presque jamais : Frappe ne rattache une réponse que dans
 * un fil qu'il a lui-même ouvert, et le rattachement automatique n'est permis
 * qu'à UNE boîte par site. Le bloc « Échanges », qui se cache quand il est vide,
 * ne paraissait donc sur aucune piste.
 *
 * ── Deux droits, deux sources ───────────────────────────────────────────────
 *
 *   • les messages RATTACHÉS se lisent au droit du DOCUMENT : qui ouvre la
 *     fiche voit sa correspondance, même passée par `contact@` qu'il ne relève
 *     pas (`messagesDuDocument`, règle posée avant ce module) ;
 *   • les messages trouvés PAR ADRESSE se lisent au droit de la BOÎTE : ceux
 *     des seules boîtes que la personne peut déjà lire dans NØDE Mail. Sans
 *     cette borne, la fiche d'un client montrerait à un commercial ce que ce
 *     client a écrit dans la boîte personnelle de son Dirigeant.
 *
 * ⚠️  PUR : ce que la route et `messagesDesAdresses` partagent.
 */

/** Les doctypes dont on sait lire les adresses — et les champs qui les portent. */
export const DOCTYPES_A_ADRESSES = ["CRM Lead", "CRM Deal", "Contact", "Customer", "Supplier"] as const;

/** Au-delà, une fiche n'est plus « une personne » : c'est un carnet. On s'arrête. */
export const ADRESSES_MAX = 10;

const ADRESSE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;

/** Une adresse e-mail, en minuscules — ou `null`. */
function adresse(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const a = v.trim().toLowerCase();
  return ADRESSE.test(a) && a.length <= 200 ? a : null;
}

/**
 * Les adresses d'un document lu chez Frappe : celle de la fiche, et pour une
 * affaire celles de ses interlocuteurs, pour un contact toutes les siennes.
 * Sans doublon, ADRESSES_MAX au plus, dans l'ordre où elles viennent.
 */
export function adressesDuDocument(doctype: string, doc: unknown): string[] {
  if (!doc || typeof doc !== "object") return [];
  const d = doc as Record<string, unknown>;
  const lignes = (champ: string, cle: string) => (Array.isArray(d[champ]) ? (d[champ] as Record<string, unknown>[]).map((l) => l?.[cle]) : []);

  const brutes: unknown[] =
    doctype === "CRM Lead"
      ? [d.email]
      : doctype === "CRM Deal"
        ? [d.email, ...lignes("contacts", "email")]
        : doctype === "Contact"
          ? [d.email_id, ...lignes("email_ids", "email_id")]
          : doctype === "Customer" || doctype === "Supplier"
            ? [d.email_id]
            : [];

  const vues = new Set<string>();
  for (const b of brutes) {
    const a = adresse(b);
    if (a) vues.add(a);
    if (vues.size === ADRESSES_MAX) break;
  }
  return [...vues];
}

/**
 * La recherche chez Frappe : dans les boîtes permises (en ET — c'est ce qui
 * cloisonne), un message dont l'expéditeur, les destinataires ou la copie
 * contiennent l'une des adresses (en OU).
 *
 * ⚠️  Le motif `LIKE` n'est pas échappé (Frappe double lui-même les
 *     antislashs : voir `motifRecherche` dans `messages.ts`) : un `_` d'adresse
 *     y vaut un joker. La recherche est donc un peu LARGE, et `concerne` la
 *     resserre à l'adresse exacte.
 */
export function rechercheParAdresses(comptes: readonly string[], adresses: readonly string[]): { filters: unknown[]; orFilters: unknown[] } {
  return {
    filters: [
      ["communication_type", "=", "Communication"],
      ["communication_medium", "=", "Email"],
      ["email_account", "in", [...comptes]],
      ["email_status", "not in", ["Trash", "Spam"]],
    ],
    orFilters: adresses.flatMap((a) => [
      ["sender", "like", `%${a}%`],
      ["recipients", "like", `%${a}%`],
      ["cc", "like", `%${a}%`],
    ]),
  };
}

/** Les adresses écrites dans un champ d'en-tête : « Jean <jean@x.fr>, paul@y.fr ». */
function adressesDuChamp(champ: unknown): string[] {
  if (typeof champ !== "string") return [];
  return (champ.toLowerCase().match(/[^\s@<>,;"']+@[^\s@<>,;"']+\.[a-z]{2,}/g) ?? []).map((a) => a.replace(/\.+$/, ""));
}

/** Le message concerne-t-il vraiment l'une des adresses — à l'adresse exacte, pas au motif ? */
export function concerne(ligne: { sender?: unknown; recipients?: unknown; cc?: unknown }, adresses: readonly string[]): boolean {
  const voulues = new Set(adresses);
  return [ligne.sender, ligne.recipients, ligne.cc].some((champ) => adressesDuChamp(champ).some((a) => voulues.has(a)));
}

/** Les deux sources réunies : sans doublon (par identifiant), les plus récents d'abord, `limite` au plus. */
export function reunir<T extends { id: string; date: string }>(a: readonly T[], b: readonly T[], limite: number): T[] {
  const vus = new Map<string, T>();
  for (const m of [...a, ...b]) if (!vus.has(m.id)) vus.set(m.id, m);
  return [...vus.values()].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0)).slice(0, limite);
}
