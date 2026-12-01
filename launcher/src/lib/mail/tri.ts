import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import {
  FrappeWriteError,
  callMethodOnTarget,
  listDocsOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import {
  resolveTenantTarget,
  type FrappeTarget,
} from "@/lib/tenancy/frappe-target";
import { comptesAutorises } from "@/lib/mail/messages";
import { assurerEcritureMessages } from "@/lib/mail/droit-ecriture";
import type { AccesMail } from "@/lib/mail/visibilite";
import {
  CATEGORIES,
  ETIQUETTES,
  MOTIFS_DESINSCRIPTION,
  PREFIXE_ETIQUETTE,
  adressesDe,
  classer,
  etiquettesPosees,
  type CategorieMail,
  type Classement,
} from "@/lib/mail/tri-regles";

/**
 * Le tri automatique — ce qui LIT et ÉCRIT. Les règles sont dans `tri-regles.ts`.
 *
 * ── Où vit la catégorie d'un message : une ÉTIQUETTE Frappe ────────────────
 *
 * La catégorie doit vivre chez Frappe, avec le message : la liste est paginée
 * et comptée par Frappe, et un filtre appliqué chez nous après coup donnerait
 * « 1–50 sur 408 » au-dessus de sept lignes. Restait à choisir où, chez Frappe.
 *
 *   • Un champ personnalisé sur `Communication` : un `ALTER TABLE` à réussir
 *     sur le site de CHAQUE client, présent et futur, et une écriture par
 *     `frappe.client.set_value` — qui RE-SAUVEGARDE le message. Or la
 *     sauvegarde d'une Communication reçue exécute
 *     `update_parent_document_on_communication` : elle rouvre le ticket ou le
 *     prospect auquel le message est rattaché, recalcule son délai de réponse,
 *     notifie. Classer quatre cents vieux messages aurait rouvert des dossiers
 *     clos.
 *
 *   • `_user_tags`, retenu. La colonne existe déjà sur tous les sites (elle est
 *     déclarée dans le doctype), `add_tags` en pose cinquante d'un appel, et
 *     l'écriture est un `db.set_value(update_modified=False)` : AUCUNE
 *     sauvegarde du document, donc aucun effet de bord, et la date de
 *     modification ne bouge pas. Vérifié dans `desk/doctype/tag/tag.py` de
 *     Frappe 15.117.
 *
 * ── Un message non classé est en « Principale » ────────────────────────────
 *
 * L'onglet Principale est un `NOT LIKE` des trois autres étiquettes : un
 * message que la passe n'a pas encore vu s'y trouve donc d'office. Entre la
 * relève (toutes les dix minutes) et la passe (toutes les cinq), une publicité
 * peut y paraître quelques minutes. C'est le bon sens de l'erreur : l'inverse
 * — un message invisible tant qu'il n'est pas classé — cacherait du courrier.
 */

const LOT = 100;
/** `add_tags` traite les documents un par un : 25 tiennent largement dans le délai de 10 s. */
const LOT_ECRITURE = 25;
/** Une adresse fait ~30 caractères, et les filtres voyagent dans l'adresse d'un GET. */
const LOT_ADRESSES = 25;
/**
 * Expéditeurs pour lesquels un seul geste peut poser une règle.
 *
 * ⚠️  Chaque règle reclasse jusqu'à deux cents messages derrière la réponse.
 *     Cinquante messages cochés de cinquante expéditeurs différents, c'est dix
 *     mille écritures chez Frappe pour un clic — sur un serveur partagé par
 *     tous les clients. Dix règles par geste suffit à ranger une boîte ; au-delà,
 *     on recommence.
 */
const MAX_REGLES_PAR_GESTE = 10;

interface LigneATrier {
  name: string;
  sender: string | null;
  subject: string | null;
  email_account: string | null;
  email_status: string | null;
}

export interface BilanTri {
  /** Messages lus sans catégorie. */
  lus: number;
  /**
   * Messages dont l'étiquette a RÉELLEMENT été posée.
   *
   * ⚠️  Distinct de `lus`, et c'est lui que le journal annonce. La première
   *     passe de production a écrit « 500 messages classés » alors que Frappe
   *     avait refusé chaque étiquette : elle comptait ce qu'elle avait LU, cinq
   *     fois de suite, puisque rien n'était jamais marqué comme classé.
   */
  ecrits: number;
  /**
   * Messages laissés SANS étiquette parce qu'une question au site (« lui
   * a-t-on déjà écrit ? », « a-t-il une fiche ? ») a échoué. Ils restent en
   * Principale et seront repris à la passe suivante : une question sans
   * réponse n'est pas une réponse « non ».
   */
  reportes: number;
  classes: Record<CategorieMail, number>;
  indesirables: number;
  /** Reste-t-il probablement des messages à classer ? (le lot était plein) */
  encore: boolean;
  /** À blanc seulement : le détail, pour juger les règles sur une vraie boîte. */
  detail?: Array<{
    expediteur: string;
    objet: string;
    categorie: CategorieMail;
    indesirable: boolean;
    raison: string;
  }>;
}

const bilanVide = (): BilanTri => ({
  lus: 0,
  ecrits: 0,
  reportes: 0,
  classes: { principal: 0, notifications: 0, promotions: 0, reseaux: 0 },
  indesirables: 0,
  encore: false,
});

// ─────────────────────────────────────────────────────────────────────────────
// PostgreSQL : les boîtes relevées, et les règles posées par les personnes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Les comptes Frappe que cette entreprise relève — TOUS, sans égard à qui les lit.
 *
 * ⚠️  La passe de fond n'est pas une personne : elle classe le courrier de
 *     toutes les boîtes, y compris les boîtes personnelles. Elle n'en LIT que
 *     l'adresse de l'expéditeur et l'objet, n'en rend rien à personne, et la
 *     catégorie qu'elle pose n'ouvre aucun droit — la liste reste filtrée par
 *     `comptesAutorises`.
 */
async function comptesReleves(
  tenantId: string,
): Promise<{ comptes: string[]; domainesMaison: string[] }> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      compte_frappe: string | null;
      adresse: string;
      entrant: boolean;
      etat: string;
    }>(
      `SELECT compte_frappe, adresse, entrant, etat FROM mail_boites
        WHERE tenant_id = app_current_tenant()`,
    );
    return {
      comptes: [
        ...new Set(
          rows
            .filter((r) => r.entrant && r.etat === "active" && r.compte_frappe)
            .map((r) => r.compte_frappe as string),
        ),
      ],
      // Toutes les boîtes de l'entreprise, relevées ou non : `ne-pas-repondre@`
      // n'est pas relevée, mais son domaine est bien celui de la maison.
      domainesMaison: [
        ...new Set(
          rows
            .map((r) => r.adresse.trim().toLowerCase().split("@")[1])
            .filter(Boolean),
        ),
      ],
    };
  });
}

const cleRegle = (compte: string, expediteur: string) =>
  `${compte}\n${expediteur.trim().toLowerCase()}`;

async function reglesDe(tenantId: string): Promise<Map<string, CategorieMail>> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      compte_frappe: string;
      expediteur: string;
      categorie: CategorieMail;
    }>(
      `SELECT compte_frappe, expediteur, categorie FROM mail_regles_tri
        WHERE tenant_id = app_current_tenant()`,
    );
    return rows;
  });
  return new Map(
    rows.map((r) => [cleRegle(r.compte_frappe, r.expediteur), r.categorie]),
  );
}

/** Les entreprises qui relèvent au moins une boîte. */
export async function espacesATrier(): Promise<string[]> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string }>(
      `SELECT DISTINCT tenant_id FROM mail_boites
        WHERE entrant AND etat = 'active' AND compte_frappe IS NOT NULL`,
    ),
  );
  return rows.map((r) => r.tenant_id);
}

// ─────────────────────────────────────────────────────────────────────────────
// Frappe : ce qu'on lit
// ─────────────────────────────────────────────────────────────────────────────

const parLots = <T>(liste: T[], taille: number): T[][] => {
  const lots: T[][] = [];
  for (let i = 0; i < liste.length; i += taille)
    lots.push(liste.slice(i, i + taille));
  return lots;
};

/** Parmi ces messages, lesquels portent un lien de désinscription ? La base répond, le corps ne voyage pas. */
async function avecDesinscription(
  target: FrappeTarget,
  ids: string[],
): Promise<Set<string>> {
  const trouves = new Set<string>();
  for (const lot of parLots(ids, LOT)) {
    const lignes = await listDocsOnTarget<{ name: string }>(
      target,
      "Communication",
      {
        fields: ["name"],
        filters: [["name", "in", lot]],
        orFilters: MOTIFS_DESINSCRIPTION.flatMap((m) => [
          ["content", "like", m],
          // Un message en texte brut n'a pas de `content` : le lien est là.
          ["text_content", "like", m],
        ]),
        limit: lot.length,
      },
    );
    for (const l of lignes) trouves.add(l.name);
  }
  return trouves;
}

/**
 * Parmi ces adresses, lesquelles sont celles de quelqu'un qu'on CONNAÎT ?
 *
 * Trois preuves, et une seule suffit : on lui a déjà écrit ; il a une fiche de
 * prospect ; il a une fiche de client ou de fournisseur.
 *
 * ⚠️  Surtout pas le doctype `Contact` seul : nos comptes portent
 *     `create_contact: 1`, donc Frappe fabrique un Contact pour CHAQUE
 *     expéditeur à la relève — Deezer compris. Voir `lib/mail/prospect.ts`.
 *
 * ⚠️  Chaque question échoue SÉPARÉMENT, et l'échec a deux sens. Un 404 ou un
 *     403 dit « ce type de fiche n'existe pas ici » (un site Freemium n'a pas
 *     ERPNext, donc pas de `Customer`) : on continue, la réponse est « non ».
 *     Toute AUTRE erreur — délai dépassé, 5xx — dit « on ne sait pas » : le
 *     résultat est rendu INCOMPLET, et l'appelant n'étiquette pas ces messages
 *     à cette passe. La première version tenait tout échec pour un « non » :
 *     un client connu partait en Promotions le jour où Frappe traînait, et la
 *     passe ne relisant que les messages sans étiquette, il y restait pour
 *     toujours. Relevé par l'audit du 23/09/2026.
 */
async function correspondantsConnus(
  target: FrappeTarget,
  adresses: string[],
  /**
   * La boîte dont on classe les messages.
   *
   * ⚠️  La question « lui a-t-on déjà écrit ? » ne porte que sur CETTE boîte.
   *     Posée sur toute l'entreprise, elle faisait du classement un oracle :
   *     quelqu'un qui lit `contact@` pouvait, en y faisant arriver un message
   *     à l'expéditeur falsifié, apprendre si un collègue avait écrit à cette
   *     adresse depuis sa boîte personnelle. Relevé par l'audit du 23/09/2026.
   *     Les fiches (prospects, clients, fournisseurs), elles, sont visibles de
   *     toute l'entreprise : la question reste posée pour elle.
   */
  compte: string,
): Promise<{ connus: Set<string>; complet: boolean }> {
  const connus = new Set<string>();
  const demandees = new Set(adresses);
  let complet = true;
  const absent = (err: unknown) =>
    err instanceof FrappeWriteError &&
    (err.status === 404 || err.status === 403);

  for (const lot of parLots(adresses, LOT_ADRESSES)) {
    const questions: Array<Promise<void>> = [
      listDocsOnTarget<{ recipients: string | null }>(target, "Communication", {
        fields: ["recipients"],
        filters: [
          ["communication_medium", "=", "Email"],
          ["sent_or_received", "=", "Sent"],
          ["email_account", "=", compte],
        ],
        // ⚠️  Sans échappement de `%`/`_`, et c'est voulu : Frappe double
        //     lui-même les antislashs d'une valeur LIKE, donc `\_` cherchait un
        //     antislash littéral — « jean_dupont@ » n'était jamais reconnu, et
        //     finissait en Promotions. Un `_` en joker rend au pire une ligne de
        //     trop, que `demandees.has` écarte par comparaison exacte.
        orFilters: lot.map((a) => ["recipients", "like", `%${a}%`]),
        limit: 200,
      }).then((lignes) => {
        for (const l of lignes)
          for (const a of adressesDe(l.recipients))
            if (demandees.has(a)) connus.add(a);
      }),
      listDocsOnTarget<{ email: string | null }>(target, "CRM Lead", {
        fields: ["email"],
        filters: [["email", "in", lot]],
        limit: lot.length,
      }).then((lignes) => {
        for (const l of lignes)
          if (l.email) connus.add(l.email.trim().toLowerCase());
      }),
      ...["Customer", "Supplier"].map((doctype) =>
        listDocsOnTarget<{ email_id: string | null }>(target, doctype, {
          fields: ["email_id"],
          filters: [["email_id", "in", lot]],
          limit: lot.length,
        }).then((lignes) => {
          for (const l of lignes)
            if (l.email_id) connus.add(l.email_id.trim().toLowerCase());
        }),
      ),
    ];
    await Promise.all(
      questions.map((q) =>
        q.catch((err) => {
          if (absent(err)) return;
          complet = false;
          console.error(
            `[mail-tri] question au site sans réponse (${compte})`,
            err,
          );
        }),
      ),
    );
  }
  return { connus, complet };
}

// ─────────────────────────────────────────────────────────────────────────────
// Frappe : ce qu'on écrit
// ─────────────────────────────────────────────────────────────────────────────

async function poserEtiquette(
  target: FrappeTarget,
  categorie: CategorieMail,
  ids: string[],
): Promise<number> {
  let faits = 0;
  for (const lot of parLots(ids, LOT_ECRITURE)) {
    try {
      await callMethodOnTarget(target, "frappe.desk.doctype.tag.tag.add_tags", {
        tags: [ETIQUETTES[categorie]],
        dt: "Communication",
        docs: lot,
      });
      faits += lot.length;
    } catch (err) {
      // ── Un lot refusé est repris message par message ───────────────────
      //
      // `add_tags` est tout ou rien : un seul message supprimé pendant la
      // passe (Frappe lève sur `get_doc`) faisait échouer les vingt-quatre
      // autres, qui restaient sans étiquette jusqu'à la passe suivante. Et un
      // délai dépassé chez nous n'empêche pas Frappe de finir : repasser un
      // par un ne pose rien deux fois (`add_tags` ignore une étiquette déjà
      // présente) et rend un compte JUSTE.
      console.error(
        `[mail-tri] étiquette ${categorie} refusée pour un lot de ${lot.length} : reprise un par un`,
        err,
      );
      for (const id of lot) {
        try {
          await callMethodOnTarget(
            target,
            "frappe.desk.doctype.tag.tag.add_tags",
            { tags: [ETIQUETTES[categorie]], dt: "Communication", docs: [id] },
          );
          faits++;
        } catch (e) {
          console.error(
            `[mail-tri] étiquette ${categorie} refusée pour ${id}`,
            e,
          );
        }
      }
    }
  }
  return faits;
}

async function retirerEtiquette(
  target: FrappeTarget,
  categorie: CategorieMail,
  id: string,
): Promise<void> {
  await callMethodOnTarget(target, "frappe.desk.doctype.tag.tag.remove_tag", {
    tag: ETIQUETTES[categorie],
    dt: "Communication",
    dn: id,
  });
}

/** Quelques écritures de front, jamais toutes : le site du client sert aussi ses écrans. */
async function enParallele<T>(
  taches: Array<() => Promise<T>>,
  largeur = 5,
): Promise<void> {
  let curseur = 0;
  await Promise.all(
    Array.from({ length: Math.min(largeur, taches.length) }, async () => {
      while (curseur < taches.length) {
        const i = curseur++;
        // Un refus n'emporte pas les autres — mais il est JOURNALISÉ. Avalé,
        // c'est ainsi que la corbeille a semblé marcher trois semaines.
        await taches[i]().catch((err) =>
          console.error("[mail-tri] écriture refusée", err),
        );
      }
    }),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// La passe
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Classe les messages reçus qui ne le sont pas encore, les plus récents d'abord.
 *
 * @param aBlanc Ne RIEN écrire, et rendre le détail. C'est ainsi que les règles
 *               ont été jugées sur une vraie boîte avant de toucher un message.
 */
export async function passeDeTri(
  tenantId: string,
  options: { limite?: number; aBlanc?: boolean } = {},
): Promise<BilanTri> {
  const bilan = bilanVide();
  const { comptes, domainesMaison } = await comptesReleves(tenantId);
  if (comptes.length === 0) return bilan;

  // Bornée et ENTIÈRE : `0.5` passait `Math.min`, et Frappe lit `cint("0.5")`
  // comme 0 — c'est-à-dire « sans limite ».
  const limite = Math.min(
    500,
    Math.max(1, Math.trunc(Number(options.limite) || LOT)),
  );
  const target = await resolveTenantTarget(tenantId);

  // ⚠️  Les permissions sont vérifiées à CHAQUE passe, avant même de savoir s'il
  //     y a quelque chose à classer. Les réparer seulement au moment d'écrire
  //     laissait les étiquettes lisibles par tous (voir `droit-ecriture.ts`)
  //     tant qu'aucun message nouveau n'arrivait. Mémorisé après le premier
  //     succès : le coût est nul ensuite.
  if (!options.aBlanc) await assurerEcritureMessages(target);

  const lignes = await listDocsOnTarget<LigneATrier>(target, "Communication", {
    fields: ["name", "sender", "subject", "email_account", "email_status"],
    filters: [
      ["communication_type", "=", "Communication"],
      ["communication_medium", "=", "Email"],
      ["sent_or_received", "=", "Received"],
      ["email_account", "in", comptes],
      ["_user_tags", "not like", `%${PREFIXE_ETIQUETTE}%`],
    ],
    orderBy: "communication_date desc",
    limit: limite,
  });
  bilan.lus = lignes.length;
  bilan.encore = lignes.length >= limite;
  if (lignes.length === 0) return bilan;

  const [desinscription, regles] = await Promise.all([
    avecDesinscription(
      target,
      lignes.map((l) => l.name),
    ),
    reglesDe(tenantId),
  ]);

  const signaux = (l: LigneATrier, connu: boolean) => ({
    expediteur: l.sender ?? "",
    objet: l.subject,
    aLienDesinscription: desinscription.has(l.name),
    correspondantConnu: connu,
    regle: regles.get(cleRegle(l.email_account ?? "", l.sender ?? "")) ?? null,
    domainesMaison,
  });

  // Premier jet sans rien savoir des fiches ; on n'interroge le CRM que pour
  // les expéditeurs dont le classement en dépend (`aVerifier`).
  const premierJet = new Map<string, Classement>(
    lignes.map((l) => [l.name, classer(signaux(l, false))]),
  );
  // Les expéditeurs dont le classement dépend d'une fiche ou d'un envoi passé,
  // groupés par boîte : la question sur les envois est posée boîte par boîte.
  const aVerifier = new Map<string, Set<string>>();
  for (const l of lignes) {
    const c = premierJet.get(l.name)!;
    const a = (l.sender ?? "").trim().toLowerCase();
    // Un message déjà en Principale n'a rien à gagner à la question — SAUF s'il
    // va partir aux indésirables : un correspondant connu ne doit pas y aller.
    if (
      !c.aVerifier ||
      (c.categorie === "principal" && !c.indesirable) ||
      !a ||
      !l.email_account
    )
      continue;
    (
      aVerifier.get(l.email_account) ??
      aVerifier.set(l.email_account, new Set()).get(l.email_account)!
    ).add(a);
  }
  const connus = new Map<string, Set<string>>();
  // Les boîtes dont une question est restée sans réponse : leurs messages
  // « à vérifier » ne sont pas étiquetés à cette passe.
  const incomplets = new Set<string>();
  for (const [compte, adresses] of aVerifier) {
    const r = await correspondantsConnus(target, [...adresses], compte);
    connus.set(compte, r.connus);
    if (!r.complet) incomplets.add(compte);
  }

  const parCategorie: Record<CategorieMail, string[]> = {
    principal: [],
    notifications: [],
    promotions: [],
    reseaux: [],
  };
  const pourriels: string[] = [];
  for (const l of lignes) {
    const premier = premierJet.get(l.name)!;
    if (premier.aVerifier && incomplets.has(l.email_account ?? "")) {
      bilan.reportes++;
      continue;
    }
    const connu =
      connus
        .get(l.email_account ?? "")
        ?.has((l.sender ?? "").trim().toLowerCase()) ?? false;
    const c = connu ? classer(signaux(l, true)) : premier;
    parCategorie[c.categorie].push(l.name);
    bilan.classes[c.categorie]++;
    if (
      c.indesirable &&
      l.email_status !== "Spam" &&
      l.email_status !== "Trash"
    )
      pourriels.push(l.name);
    if (options.aBlanc) {
      (bilan.detail ??= []).push({
        expediteur: l.sender ?? "",
        objet: (l.subject ?? "").slice(0, 80),
        categorie: c.categorie,
        indesirable: c.indesirable,
        raison: c.raison,
      });
    }
  }
  bilan.indesirables = pourriels.length;
  if (options.aBlanc) return bilan;

  for (const c of CATEGORIES)
    bilan.ecrits += await poserEtiquette(target, c, parCategorie[c]);

  // Le seul cas où l'on RE-SAUVEGARDE un message : `email_status` n'a pas
  // d'autre porte. Il est rare (un objet marqué par l'hébergeur), et c'est déjà
  // le chemin du bouton « indésirable » de l'écran.
  await enParallele(
    pourriels.map(
      (id) => () =>
        callMethodOnTarget(target, "frappe.client.set_value", {
          doctype: "Communication",
          name: id,
          fieldname: "email_status",
          value: "Spam",
        }),
    ),
  );

  return bilan;
}

// ─────────────────────────────────────────────────────────────────────────────
// Qui déclenche la passe
// ─────────────────────────────────────────────────────────────────────────────

const enCours = new Map<string, Promise<BilanTri>>();
const dernierDepart = new Map<string, number>();

/**
 * Les travaux « après la réponse » d'une entreprise, l'un APRÈS l'autre.
 *
 * Reclasser un expéditeur, rendre ses messages au tri automatique : chacun
 * peut valoir deux cents écritures chez Frappe. Lancés en parallèle par vingt
 * clics, ils se marcheraient dessus (une étiquette retirée pendant qu'une
 * autre se pose) et occuperaient le serveur partagé de tous les clients. La
 * file sérialise par entreprise ; `enforceRateLimit` borne ce qui y entre.
 */
const files = new Map<string, Promise<void>>();

function enFile(tenantId: string, travail: () => Promise<void>): Promise<void> {
  const precedent = files.get(tenantId) ?? Promise.resolve();
  const suivant = precedent.then(travail, travail).finally(() => {
    if (files.get(tenantId) === suivant) files.delete(tenantId);
  });
  files.set(tenantId, suivant);
  return suivant;
}

/** Une seule passe à la fois par entreprise, dans ce processus. */
function passeUnique(tenantId: string): Promise<BilanTri> {
  const deja = enCours.get(tenantId);
  if (deja) return deja;
  dernierDepart.set(tenantId, Date.now());
  const p = passeDeTri(tenantId).finally(() => enCours.delete(tenantId));
  enCours.set(tenantId, p);
  return p;
}

/**
 * À l'ouverture de la messagerie : classer ce qui vient d'arriver, sans faire
 * attendre l'écran.
 *
 * ⚠️  Chaque clic dans `/mail` est une navigation, donc un rendu de la page,
 *     donc un appel ici. Sans ce frein, lire vingt messages lancerait vingt
 *     passes. Une par minute et demie suffit : la relève, elle, n'a lieu que
 *     toutes les dix minutes.
 */
export function declencherTri(tenantId: string): Promise<BilanTri | null> {
  const dernier = dernierDepart.get(tenantId) ?? 0;
  if (Date.now() - dernier < 90_000) return Promise.resolve(null);
  return passeUnique(tenantId).catch((err) => {
    console.error("[mail-tri] passe à l'ouverture interrompue", err);
    return null;
  });
}

interface BilanGlobal {
  espaces: number;
  classes: number;
  erreurs: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/**
 * Le bilan de la DERNIÈRE passe de l'ordonnanceur — ce sur quoi il alerte.
 *
 * La route répond avant de travailler : sans ce bilan, une passe qui échoue à
 * chaque tour produirait un 200 toutes les cinq minutes et un journal que
 * personne ne lit. C'est exactement ce qu'aurait fait le refus d'écriture qui
 * est resté invisible trois semaines.
 */
export function dernierBilanGlobal(): BilanGlobal | null {
  return dernier;
}

/** La passe de l'ordonnanceur : toutes les entreprises, l'une après l'autre. `null` si une passe tourne déjà. */
export function lancerTriGlobal(): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const espaces = await espacesATrier();
    let classes = 0;
    let erreurs = 0;
    for (const tenantId of espaces) {
      try {
        // Une boîte neuve arrive avec des centaines de messages : on enchaîne
        // quelques lots pour qu'elle soit rangée en une passe, pas en une heure.
        for (let tour = 0; tour < 5; tour++) {
          const b = await passeUnique(tenantId);
          classes += b.ecrits;
          // `reportes` : une question sans réponse n'est pas une panne
          // d'écriture — ces messages seront repris au tour suivant.
          if (b.lus - b.reportes > 0 && b.ecrits === 0) {
            // Tout a été refusé : relire les mêmes cent messages quatre fois de
            // plus ne changerait rien, et c'est une PANNE, pas une boîte vide.
            erreurs++;
            console.error(
              `[mail-tri] entreprise ${tenantId} : ${b.lus} message(s) à classer, aucune étiquette acceptée`,
            );
            break;
          }
          if (!b.encore) break;
        }
      } catch (err) {
        erreurs++;
        console.error(
          `[mail-tri] entreprise ${tenantId} : passe interrompue`,
          err,
        );
      }
    }
    dernier = {
      espaces: espaces.length,
      classes,
      erreurs,
      fin: new Date().toISOString(),
    };
    return dernier;
  })().finally(() => {
    passeGlobale = null;
  });
  return passeGlobale;
}

// ─────────────────────────────────────────────────────────────────────────────
// Le geste de la personne : « ranger dans… »
// ─────────────────────────────────────────────────────────────────────────────

export interface ResultatRangement {
  faits: number;
  ignores: number;
  /** Expéditeurs pour lesquels une règle a été posée. */
  regles: number;
  /**
   * Expéditeurs pour lesquels AUCUNE règle n'a été posée, parce que leur
   * adresse change à chaque message.
   *
   * ⚠️  Frappe remplit `sender` avec l'en-tête Reply-To quand il existe. GitHub,
   *     les places de marché, les outils de tickets y mettent une adresse PAR
   *     FIL (`reply+a1b2c3@reply.github.com`) : une règle posée dessus ne
   *     s'appliquerait qu'à ce fil, alors que l'écran promet « reçus et à
   *     venir ». On ne la pose pas, et on le dit.
   */
  nonMemorisables: number;
}

/** Une adresse de réponse fabriquée pour un seul fil : `+` dans la partie locale, ou un domaine `reply.` */
function adresseChangeante(adresse: string): boolean {
  const [locale, domaine] = adresse.split("@");
  return locale.includes("+") || /^(?:reply|replies)[.-]/.test(domaine ?? "");
}

/**
 * Déplace des messages vers une catégorie et, si la personne le demande,
 * retient la règle pour leurs expéditeurs.
 *
 * ── Le droit est dans le FILTRE ────────────────────────────────────────────
 *
 * Comme partout dans ce module : on demande à Frappe « parmi ces identifiants,
 * lesquels sont dans MES boîtes ? ». Un identifiant étranger glissé dans le lot
 * n'est pas refusé — il est IGNORÉ, et compté comme tel.
 *
 * ── La règle vaut pour UNE boîte ───────────────────────────────────────────
 *
 * Elle est rattachée à la boîte du message, pas à l'entreprise : « ranger ce
 * fournisseur en Principale » décidé sur `compta@` n'a pas à reclasser le
 * courrier de la boîte personnelle d'un collègue. La catégorie, elle, est une
 * propriété du MESSAGE — comme la corbeille — et ceux qui partagent la boîte la
 * voient tous.
 */
export async function rangerDans(
  tenantId: string,
  acces: AccesMail,
  ids: string[],
  categorie: CategorieMail,
  memoriser: boolean,
): Promise<ResultatRangement & { suite: (() => Promise<void>) | null }> {
  const demandes = [...new Set(ids.map((i) => i.trim()).filter(Boolean))].slice(
    0,
    50,
  );
  const rien = {
    faits: 0,
    ignores: demandes.length,
    regles: 0,
    nonMemorisables: 0,
    suite: null,
  };
  if (demandes.length === 0) return rien;

  const comptes = await comptesAutorises(tenantId, acces);
  if (comptes.length === 0) return rien;

  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<{
    name: string;
    sender: string | null;
    email_account: string | null;
    _user_tags: string | null;
  }>(target, "Communication", {
    fields: ["name", "sender", "email_account", "_user_tags"],
    filters: [
      ["name", "in", demandes],
      ["email_account", "in", comptes],
    ],
    limit: demandes.length,
  });
  if (lignes.length === 0) return rien;

  await assurerEcritureMessages(target);

  // ⚠️  TOUTES les étiquettes de tri autres que la cible sont retirées, pas
  //     seulement « la » catégorie lue. Un message peut en porter deux (une
  //     pose à la main pendant qu'une passe lisait) ; n'en retirer qu'une
  //     laissait l'autre, et l'écran affirmait un rangement que la liste ne
  //     montrait pas. `remove_tag` n'a pas de forme groupée : une par message.
  await enParallele(
    lignes.flatMap((l) =>
      etiquettesPosees(l._user_tags)
        .filter((c) => c !== categorie)
        .map((c) => () => retirerEtiquette(target, c, l.name)),
    ),
  );
  const faits = await poserEtiquette(
    target,
    categorie,
    lignes
      .filter((l) => !etiquettesPosees(l._user_tags).includes(categorie))
      .map((l) => l.name),
  );
  const dejaLa = lignes.filter((l) =>
    etiquettesPosees(l._user_tags).includes(categorie),
  ).length;

  let regles = 0;
  let nonMemorisables = 0;
  let suite: (() => Promise<void>) | null = null;
  if (memoriser) {
    const paires = new Map<string, { compte: string; expediteur: string }>();
    const ecartees = new Set<string>();
    for (const l of lignes) {
      if (paires.size >= MAX_REGLES_PAR_GESTE) break;
      const expediteur = (l.sender ?? "").trim().toLowerCase();
      if (!expediteur.includes("@") || !l.email_account) continue;
      if (adresseChangeante(expediteur)) {
        ecartees.add(expediteur);
        continue;
      }
      paires.set(cleRegle(l.email_account, expediteur), {
        compte: l.email_account,
        expediteur,
      });
    }
    await withTenant(tenantId, async (tx) => {
      for (const p of paires.values()) {
        await tx.query(
          `INSERT INTO mail_regles_tri (tenant_id, compte_frappe, expediteur, categorie, cree_par)
           VALUES (app_current_tenant(), $1, $2, $3, $4)
           ON CONFLICT (tenant_id, compte_frappe, expediteur)
           DO UPDATE SET categorie = EXCLUDED.categorie, cree_par = EXCLUDED.cree_par, maj_le = now()`,
          [p.compte, p.expediteur, categorie, acces.userId],
        );
      }
    });
    regles = paires.size;
    nonMemorisables = ecartees.size;

    // « Et les autres messages de cet expéditeur ? » — ils suivent, APRÈS la
    // réponse : deux cents étiquettes à déplacer ne doivent pas faire attendre
    // le clic. L'appelant passe `suite` à `after()`.
    const aReclasser = [...paires.values()];
    suite = () =>
      enFile(tenantId, async () => {
        for (const p of aReclasser)
          await reclasserExpediteur(target, p.compte, p.expediteur, categorie);
      });
  }

  return {
    faits: faits + dejaLa,
    ignores: demandes.length - lignes.length,
    regles,
    nonMemorisables,
    suite,
  };
}

/**
 * Les messages reçus de cet expéditeur dans cette boîte, page par page, jusqu'à
 * ce que le filtre n'en rende plus — dix pages au plus.
 *
 * ⚠️  Une seule page de 200 laissait les plus anciens dans leur ancien onglet
 *     pour toujours, alors que l'écran promet « reçus et à venir ». Le filtre
 *     passé ici doit EXCLURE ce que `traiter` vient de faire, sinon la boucle
 *     relirait la même page ; d'où la garde « aucun progrès ».
 */
async function parPages(
  target: FrappeTarget,
  compte: string,
  expediteur: string,
  filtreEtiquette: unknown,
  traiter: (
    lignes: { name: string; _user_tags: string | null }[],
  ) => Promise<number>,
): Promise<void> {
  for (let page = 0; page < 10; page++) {
    const lignes = await listDocsOnTarget<{
      name: string;
      _user_tags: string | null;
    }>(target, "Communication", {
      fields: ["name", "_user_tags"],
      filters: [
        ["communication_medium", "=", "Email"],
        ["sent_or_received", "=", "Received"],
        ["email_account", "=", compte],
        ["sender", "=", expediteur],
        filtreEtiquette,
      ],
      orderBy: "communication_date desc",
      limit: 200,
    });
    if (lignes.length === 0) return;
    const progres = await traiter(lignes);
    if (lignes.length < 200 || progres === 0) return;
  }
}

/** Aligne sur la règle les messages déjà reçus de cet expéditeur dans cette boîte. */
async function reclasserExpediteur(
  target: FrappeTarget,
  compte: string,
  expediteur: string,
  categorie: CategorieMail,
): Promise<void> {
  await parPages(
    target,
    compte,
    expediteur,
    ["_user_tags", "not like", `%${ETIQUETTES[categorie]}%`],
    async (lignes) => {
      await enParallele(
        lignes.flatMap((l) =>
          etiquettesPosees(l._user_tags)
            .filter((c) => c !== categorie)
            .map((c) => () => retirerEtiquette(target, c, l.name)),
        ),
      );
      return poserEtiquette(
        target,
        categorie,
        lignes.map((l) => l.name),
      );
    },
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Les règles posées : les voir, en retirer une
// ─────────────────────────────────────────────────────────────────────────────

export interface RegleTri {
  compteFrappe: string;
  /** La boîte telle qu'elle est déclarée chez nous — `null` si elle a été retirée depuis. */
  boiteLibelle: string | null;
  boiteAdresse: string | null;
  expediteur: string;
  categorie: CategorieMail;
  /** Qui l'a posée. `null` si cette personne a quitté l'entreprise. */
  creeParNom: string | null;
  creeLe: string;
  majLe: string;
}

/**
 * Les règles des boîtes que l'appelant lit.
 *
 * ── Le droit est celui de LIRE la boîte, comme pour poser la règle ─────────
 *
 * Une règle appartient à la boîte, pas à la personne qui l'a posée : sur
 * `compta@`, trois collègues la voient et chacun peut la retirer — c'est
 * exactement ce que « Ranger dans… » leur permet déjà de faire à l'envers. Un
 * droit de retrait réservé à l'auteur laisserait une règle orpheline le jour
 * où il quitte l'entreprise.
 *
 * Le filtre par comptes est dans le SQL, à partir de `comptesAutorises` — le
 * même que la liste des messages. Une liste vide rend une liste vide.
 */
export async function reglesVisibles(
  tenantId: string,
  acces: AccesMail,
): Promise<RegleTri[]> {
  const comptes = await comptesAutorises(tenantId, acces);
  if (comptes.length === 0) return [];

  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      compte_frappe: string;
      boite_libelle: string | null;
      boite_adresse: string | null;
      expediteur: string;
      categorie: CategorieMail;
      cree_par_nom: string | null;
      cree_le: string;
      maj_le: string;
    }>(
      // ⚠️  `LEFT JOIN` des deux côtés : une règle survit au retrait de sa boîte
      //     (pas de clé étrangère, c'est voulu — voir la migration 056) et au
      //     départ de son auteur (`ON DELETE SET NULL`). Une jointure stricte
      //     ferait disparaître de l'écran des règles qui, elles, s'appliquent
      //     toujours.
      `SELECT r.compte_frappe, b.libelle AS boite_libelle, b.adresse AS boite_adresse,
              r.expediteur, r.categorie, u.full_name AS cree_par_nom,
              r.cree_le::text AS cree_le, r.maj_le::text AS maj_le
         FROM mail_regles_tri r
         LEFT JOIN LATERAL (
           SELECT libelle, adresse FROM mail_boites
            WHERE tenant_id = app_current_tenant() AND compte_frappe = r.compte_frappe
            ORDER BY created_at LIMIT 1
         ) b ON true
         LEFT JOIN users u ON u.id = r.cree_par
        WHERE r.tenant_id = app_current_tenant()
          AND r.compte_frappe = ANY($1::varchar[])
        ORDER BY b.libelle NULLS LAST, r.compte_frappe, r.expediteur`,
      [comptes],
    );
    return rows;
  });

  return rows.map((r) => ({
    compteFrappe: r.compte_frappe,
    boiteLibelle: r.boite_libelle,
    boiteAdresse: r.boite_adresse,
    expediteur: r.expediteur,
    categorie: r.categorie,
    creeParNom: r.cree_par_nom,
    creeLe: r.cree_le,
    majLe: r.maj_le,
  }));
}

/**
 * Retire une règle, et rend les messages de cet expéditeur au tri automatique.
 *
 * ── Ce que « retirer » veut dire pour les messages déjà reçus ──────────────
 *
 * Retirer la seule ligne de PostgreSQL laisserait les messages là où la règle
 * les avait mis, avec son étiquette : l'écran dirait « plus de règle » et rien
 * ne bougerait. On retire donc aussi leur étiquette — ils reparaissent en
 * Principale — et une passe les reclasse aussitôt selon les règles générales,
 * APRÈS la réponse (`suite`, à passer à `after()`). C'est le sens qu'on attend
 * de « supprimer la règle » : revenir à ce que le logiciel aurait fait seul.
 *
 * Rend `false` si la règle n'est pas dans les boîtes de l'appelant — ou
 * n'existe pas ; on ne distingue pas, comme partout dans ce module.
 */
export async function supprimerRegle(
  tenantId: string,
  acces: AccesMail,
  compteFrappe: string,
  expediteur: string,
): Promise<{ suite: () => Promise<void> } | false> {
  const comptes = await comptesAutorises(tenantId, acces);
  // ⚠️  Le compte demandé doit être dans la liste : sans ce test, le filtre
  //     SQL ci-dessous porterait sur une valeur venue de la requête, et un
  //     identifiant de boîte deviné suffirait à retirer la règle d'un autre.
  if (!comptes.includes(compteFrappe)) return false;
  const adresse = expediteur.trim().toLowerCase();
  if (!adresse.includes("@")) return false;

  const supprimee = await withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `DELETE FROM mail_regles_tri
        WHERE tenant_id = app_current_tenant() AND compte_frappe = $1 AND expediteur = $2`,
      [compteFrappe, adresse],
    );
    return (rowCount ?? 0) > 0;
  });
  if (!supprimee) return false;

  return {
    suite: () =>
      enFile(tenantId, async () => {
        const target = await resolveTenantTarget(tenantId);
        await assurerEcritureMessages(target);
        await parPages(
          target,
          compteFrappe,
          adresse,
          ["_user_tags", "like", `%${PREFIXE_ETIQUETTE}%`],
          async (lignes) => {
            let retirees = 0;
            await enParallele(
              lignes.flatMap((l) =>
                etiquettesPosees(l._user_tags).map((c) => async () => {
                  await retirerEtiquette(target, c, l.name);
                  retirees++;
                }),
              ),
            );
            return retirees;
          },
        );
        // Sans étiquette, ils sont en Principale ; la passe les range tout de
        // suite plutôt que dans cinq minutes — et sans le frein de l'ouverture,
        // qui n'a pas lieu d'être ici.
        //
        // ⚠️  Une passe NEUVE : celle qui tournerait déjà a lu la liste AVANT
        //     le retrait des étiquettes, et ne verrait pas ces messages. On
        //     attend qu'elle finisse, puis on en lance une.
        await enCours.get(tenantId)?.catch(() => undefined);
        await passeUnique(tenantId);
      }),
  };
}
