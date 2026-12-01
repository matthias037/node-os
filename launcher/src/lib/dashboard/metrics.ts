import { withTenant } from "@/lib/db/tenant";
import { MOTIFS_DE_CONSOMMATION, logicielDuMotif } from "@/lib/credits/motifs";
import { planAllows, planOf, type PlanId } from "@/config/plans";
import type { ServerSession } from "@/lib/auth/session";
import { peutLire } from "@/lib/sessions/visibilite";

/**
 * Indicateurs du tableau de bord.
 *
 * ── Trois règles, et elles décident de tout ─────────────────────────────────
 *
 * **1. Aucun chiffre inventé.** L'écran d'origine affichait « 148 200 € »,
 * « 42 Pistes », « 42h économisées » — des valeurs en dur, identiques pour tous
 * les clients. Sur une démonstration, un prospect qui reconnaît les chiffres
 * d'un autre écran comprend qu'ils sont faux, et doute alors de tout le reste.
 *
 * **2. Rien hors du forfait.** Un client Freemium n'a pas l'ERP : lui montrer un
 * « chiffre d'affaires », fût-il à zéro, lui présente un logiciel qu'il ne peut
 * pas ouvrir. Les blocs sont CONSTRUITS à partir du forfait, pas masqués après
 * coup — ce qui n'est pas calculé ne peut pas fuiter.
 *
 * **3. ⚠️  ZÉRO N'EST PAS UNE MESURE.** C'est la règle ajoutée le 03/09/2026, et
 * la plus importante des trois en pratique.
 *
 *     Mesuré sur le premier client réel : 0 piste, 0 affaire, 0 facture, 0 devis,
 *     0 salarié, 0 projet, 0 tâche en retard. Tout à zéro sauf la messagerie.
 *     Une grille de douze cartes à « 0 » ne dit pas « votre entreprise va
 *     bien » : elle dit « ce logiciel est cassé ». Et elle le dit précisément au
 *     moment le plus fragile, celui où le client vient d'arriver.
 *
 *     D'où TROIS états, et non deux :
 *
 *       • `mesure`       un nombre réel, issu d'une lecture ;
 *       • `vide`         le logiciel répond, il n'y a simplement rien encore.
 *                        On affiche alors une INVITATION À COMMENCER, jamais un
 *                        « 0 » ;
 *       • `injoignable`  la lecture a échoué. On le dit — un « 0 » ici serait un
 *                        mensonge, et le pire des trois.
 *
 * ── Le rôle change la QUESTION, pas seulement l'affichage ───────────────────
 *
 * Un Dirigeant veut l'état de son entreprise ; un salarié, l'état de SON
 * travail. Les deux ne regardent donc pas les mêmes indicateurs, et le salarié
 * reçoit les siens FILTRÉS SUR LUI — pas la même mesure avec un autre titre.
 *
 * ⚠️  « Mon pipeline » affiché à un salarié comptait en réalité TOUTES les
 *     affaires que ses permissions Frappe lui laissaient voir, c'est-à-dire
 *     l'entreprise entière pour un commercial. Le titre mentait. Les lectures
 *     portent désormais un filtre explicite sur la personne.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Formes
// ═══════════════════════════════════════════════════════════════════════════

export type EtatIndicateur = "mesure" | "vide" | "injoignable";

export interface DashboardMetric {
  /**
   * Identifiant UNIQUE de l'indicateur.
   *
   * ⚠️  Il servait de clé de rendu React et valait le nom du logiciel : deux
   *     indicateurs d'un même logiciel produisaient donc deux enfants de même
   *     clé, ce que React résout en réutilisant le mauvais nœud. Tant qu'il n'y
   *     avait qu'une carte par logiciel, le défaut dormait.
   */
  key: string;
  /** Logiciel auquel il appartient, pour le regroupement à l'écran. */
  groupe: string;
  label: string;
  value: string;
  hint?: string;
  etat: EtatIndicateur;
  href?: string;
  /**
   * Ce qu'on propose de faire quand il n'y a rien.
   *
   * C'est la contrepartie de la règle 3 : dire « rien encore » sans dire
   * « voici comment commencer » laisse l'utilisateur devant une page inerte.
   */
  action?: { libelle: string; href: string };
}

export interface RepartitionLigne {
  libelle: string;
  valeur: number;
  /** Part du total, entre 0 et 1. Calculée ici : l'écran ne recalcule rien. */
  part: number;
}

export interface DashboardPayload {
  role: "manager" | "employee";
  plan: PlanId;
  planLabel: string;
  tenantName: string;
  /** Blocs principaux, déjà filtrés par le forfait et le rôle. */
  metrics: DashboardMetric[];
  credits: {
    balance: number;
    included: number;
    /** Consommés sur 30 jours. Par l'entreprise, ou par le salarié seul. */
    spent30d: number;
    /** Par logiciel. Vide pour un salarié : voir `repartitionParPersonne`. */
    parLogiciel: RepartitionLigne[];
    /** Par personne. ⚠️  DIRIGEANT UNIQUEMENT. */
    parPersonne: RepartitionLigne[];
  };
  activity: Array<{
    id: string;
    app: string;
    title: string;
    subtitle?: string;
    at: string;
    href?: string;
  }>;
  /** Modules du forfait n'ayant encore aucune source de données. */
  notMeasuredYet: string[];
}

// ═══════════════════════════════════════════════════════════════════════════
// Lectures
// ═══════════════════════════════════════════════════════════════════════════

/** Lecture Frappe au nom de l'appelant : ses permissions, jamais plus. */
async function frappeRead<T>(
  baseUrl: string,
  site: string | null,
  sid: string,
  path: string,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: {
        Accept: "application/json",
        Cookie: `sid=${sid}`,
        ...(site ? { "X-Frappe-Site-Name": site } : {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    // Frappe indisponible : l'indicateur est annoncé injoignable, et le reste du
    // tableau de bord s'affiche. Une page entière en erreur pour un compteur
    // manquant serait disproportionné.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface Agregat {
  n: number;
  somme: number;
}

/**
 * Un COMPTE et une SOMME en une seule requête, calculés PAR LE SERVEUR.
 *
 * ── Ce que cela remplace ───────────────────────────────────────────────────
 *
 * ⚠️  Les deux seuls indicateurs existants rapatriaient TOUTES LES LIGNES pour
 *     les additionner en JavaScript :
 *
 *       /api/resource/Sales Invoice?fields=["grand_total","status"]&limit_page_length=0
 *
 *     Sur un client à dix mille factures, c'est dix mille lignes qui traversent
 *     le réseau à chaque ouverture du tableau de bord, pour afficher un nombre.
 *     Le coût croît avec le succès du client — le pire moment pour ralentir.
 *
 * Vérifié à l'exécution sur le site réel : `fields=["sum(x) as somme",
 * "count(name) as n"]` est accepté par `/api/resource` et rend l'agrégat.
 *
 * ⚠️  `somme` revient à `null` quand aucune ligne ne correspond — SQL, pas
 *     Frappe. Le `?? 0` n'est donc pas de la prudence décorative.
 */
async function agregat(
  baseUrl: string,
  site: string | null,
  sid: string,
  doctype: string,
  champSomme: string | null,
  filtres: unknown[],
): Promise<Agregat | null> {
  const fields = champSomme
    ? [`sum(\`${champSomme}\`) as somme`, "count(name) as n"]
    : ["count(name) as n"];
  const chemin =
    `/api/resource/${encodeURIComponent(doctype)}` +
    `?fields=${encodeURIComponent(JSON.stringify(fields))}` +
    `&filters=${encodeURIComponent(JSON.stringify(filtres))}` +
    `&limit_page_length=1`;

  const r = await frappeRead<{ data?: Array<{ n?: number; somme?: number | null }> }>(
    baseUrl, site, sid, chemin,
  );
  if (!r?.data?.[0]) return null;
  return { n: Number(r.data[0].n ?? 0), somme: Number(r.data[0].somme ?? 0) };
}

const euros = (v: number) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(v);

const nombre = (v: number) => new Intl.NumberFormat("fr-FR").format(v);

const pluriel = (n: number, mot: string, suffixe = "s") =>
  `${nombre(n)} ${mot}${n > 1 ? suffixe : ""}`;

/** Aujourd'hui en ISO court, pour les comparaisons de dates Frappe. */
function jourISO(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Construit une carte à partir d'un agrégat, en respectant les trois états.
 *
 * ⚠️  L'ordre des tests n'est pas indifférent : `null` (injoignable) AVANT
 *     `n === 0` (vide). Les intervertir ferait annoncer « rien encore » sur une
 *     panne de lecture — c'est-à-dire affirmer au client que ses données
 *     n'existent pas.
 */
function carte(p: {
  key: string;
  groupe: string;
  label: string;
  href?: string;
  agg: Agregat | null;
  /** Valeur affichée quand il y a de quoi mesurer. */
  valeur: (a: Agregat) => string;
  indice?: (a: Agregat) => string | undefined;
  /** Texte du cas « rien encore », et l'action proposée. */
  vide: string;
  action?: { libelle: string; href: string };
  /** Vrai si zéro est une MESURE et non une absence — « 0 impayé » est une bonne nouvelle. */
  zeroEstUneReponse?: boolean;
}): DashboardMetric {
  const base = { key: p.key, groupe: p.groupe, label: p.label, href: p.href };

  if (p.agg === null) {
    return {
      ...base,
      value: "—",
      hint: "Lecture momentanément impossible",
      etat: "injoignable",
    };
  }
  if (p.agg.n === 0 && !p.zeroEstUneReponse) {
    return { ...base, value: "—", hint: p.vide, etat: "vide", action: p.action };
  }
  return {
    ...base,
    value: p.valeur(p.agg),
    hint: p.indice?.(p.agg),
    etat: "mesure",
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Le calcul
// ═══════════════════════════════════════════════════════════════════════════

export async function loadDashboard(
  session: ServerSession,
  frappeBase: string,
  site: string | null,
  sid: string,
): Promise<DashboardPayload> {
  const isManager = session.isManager;
  const moi = session.frappeUser;
  const metrics: DashboardMetric[] = [];
  const notMeasuredYet: string[] = [];

  const lire = (dt: string, somme: string | null, filtres: unknown[]) =>
    agregat(frappeBase, site, sid, dt, somme, filtres);

  const auj = jourISO();
  const debutMois = `${auj.slice(0, 7)}-01`;
  const ilYA7j = jourISO(new Date(Date.now() - 7 * 864e5));

  // ── CRM ───────────────────────────────────────────────────────────────────
  //
  // Le salarié voit LES SIENNES. `deal_owner` et `lead_owner` portent l'adresse
  // Frappe : le filtre est donc exact, là où les permissions seules laissaient
  // un commercial compter l'entreprise entière sous le titre « Mon pipeline ».
  if (planAllows(session.plan, "crm")) {
    const mienCRM = (champ: string) => (isManager ? [] : [[champ, "=", moi]]);

    const [pistes, affaires] = await Promise.all([
      lire("CRM Lead", null, [
        ["converted", "=", 0],
        ...mienCRM("lead_owner"),
      ]),
      lire("CRM Deal", "deal_value", [
        ["status", "not in", ["Won", "Lost"]],
        ...mienCRM("deal_owner"),
      ]),
    ]);

    metrics.push(
      carte({
        key: "crm-pistes",
        groupe: "CRM",
        label: isManager ? "Pistes à qualifier" : "Mes pistes à qualifier",
        href: "/crm",
        agg: pistes,
        valeur: (a) => pluriel(a.n, "piste"),
        indice: () => "Non encore converties en affaire",
        vide: "Aucune piste enregistrée pour l'instant",
        action: { libelle: "Ouvrir le CRM", href: "/crm" },
      }),
      carte({
        key: "crm-pipeline",
        groupe: "CRM",
        label: isManager ? "Pipeline en cours" : "Mon pipeline",
        href: "/crm",
        agg: affaires,
        valeur: (a) => euros(a.somme),
        indice: (a) => `${pluriel(a.n, "affaire")} ouverte${a.n > 1 ? "s" : ""}`,
        vide: "Aucune affaire en cours",
        action: { libelle: "Ouvrir le CRM", href: "/crm" },
      }),
    );
  }

  // ── Gestion (ERP) ─────────────────────────────────────────────────────────
  //
  // ⚠️  RÉSERVÉ AU DIRIGEANT. Le chiffre d'affaires et les impayés engagent
  //     l'entreprise, pas la personne. Un salarié y verrait de toute façon un
  //     tiret — ses permissions Frappe lui refusent les factures — mais lui
  //     présenter une carte vide revient à lui annoncer un indicateur qui ne le
  //     concerne pas.
  if (isManager && planAllows(session.plan, "erp")) {
    const [impayes, devis, moisCourant] = await Promise.all([
      lire("Sales Invoice", "outstanding_amount", [
        ["docstatus", "=", 1],
        ["status", "in", ["Unpaid", "Overdue", "Partly Paid"]],
      ]),
      lire("Quotation", "grand_total", [
        ["docstatus", "=", 1],
        ["status", "in", ["Open", "Draft"]],
      ]),
      lire("Sales Invoice", "grand_total", [
        ["docstatus", "=", 1],
        ["posting_date", ">=", debutMois],
      ]),
    ]);

    metrics.push(
      carte({
        key: "erp-impayes",
        groupe: "Gestion",
        label: "Reste à encaisser",
        // ⚠️  `/erp`, notre écran — PAS `/app`, qui est le bureau Frappe brut.
        //     La tuile y envoyait le client, en dehors du produit.
        href: "/erp/factures-vente",
        agg: impayes,
        valeur: (a) => euros(a.somme),
        indice: (a) => `${pluriel(a.n, "facture")} non réglée${a.n > 1 ? "s" : ""}`,
        vide: "Aucune facture en attente de règlement",
        action: { libelle: "Voir la facturation", href: "/erp/factures-vente" },
        // « 0 impayé » est une bonne nouvelle, pas une absence de données — mais
        // seulement si des factures existent. `n === 0` ici signifie « aucune
        // facture impayée », ce qui est bien une réponse.
        zeroEstUneReponse: false,
      }),
      carte({
        key: "erp-devis",
        groupe: "Gestion",
        label: "Devis en attente",
        href: "/erp/devis",
        agg: devis,
        valeur: (a) => euros(a.somme),
        indice: (a) => `${pluriel(a.n, "devis", "")} sans réponse`,
        vide: "Aucun devis en attente",
        action: { libelle: "Créer un devis", href: "/erp/devis/nouveau" },
      }),
      carte({
        key: "erp-ca-mois",
        groupe: "Gestion",
        label: "Facturé ce mois",
        href: "/erp/factures-vente",
        agg: moisCourant,
        valeur: (a) => euros(a.somme),
        indice: (a) => `${pluriel(a.n, "facture")} émise${a.n > 1 ? "s" : ""} depuis le 1er`,
        vide: "Aucune facture émise ce mois-ci",
        action: { libelle: "Facturer", href: "/erp/factures-vente/nouveau" },
      }),
    );
  }

  // ── Ressources humaines ───────────────────────────────────────────────────
  if (planAllows(session.plan, "rh")) {
    if (isManager) {
      const [effectif, conges] = await Promise.all([
        lire("Employee", null, [["status", "=", "Active"]]),
        lire("Leave Application", null, [["status", "=", "Open"]]),
      ]);

      metrics.push(
        carte({
          key: "rh-effectif",
          groupe: "Ressources humaines",
          // ⚠️  « Salariés en poste », jamais « Effectif ». L'effectif au sens du
          //     Code du travail est un calcul au prorata (temps partiel, CDD),
          //     avec des seuils à obligations. Ce compteur ne le fait pas.
          label: "Salariés en poste",
          href: "/rh/salaries",
          agg: effectif,
          valeur: (a) => pluriel(a.n, "salarié"),
          indice: () => "Fiches au statut « En poste »",
          vide: "Aucune fiche salarié créée",
          action: { libelle: "Ajouter un salarié", href: "/rh/salaries/nouveau" },
        }),
        carte({
          key: "rh-conges",
          groupe: "Ressources humaines",
          label: "Congés à valider",
          href: "/rh/conges",
          agg: conges,
          valeur: (a) => pluriel(a.n, "demande"),
          indice: () => "En attente de votre décision",
          vide: "Aucune demande en attente",
          // Rien à valider est une bonne nouvelle : pas d'invitation à agir.
        }),
      );
    } else {
      // Le salarié voit LES SIENS, et rien de ses collègues.
      const miennes = await lire("Leave Application", null, [
        ["status", "=", "Open"],
        ["owner", "=", moi],
      ]);
      metrics.push(
        carte({
          key: "rh-mes-conges",
          groupe: "Ressources humaines",
          label: "Mes demandes en cours",
          href: "/rh/conges",
          agg: miennes,
          valeur: (a) => pluriel(a.n, "demande"),
          indice: () => "En attente de validation",
          vide: "Aucune demande en cours",
          action: { libelle: "Demander un congé", href: "/rh/conges/nouveau" },
        }),
      );
    }
  }

  // ── Projets ───────────────────────────────────────────────────────────────
  if (planAllows(session.plan, "gantt")) {
    // ⚠️  `_assign` est une LISTE JSON, pas une chaîne : la comparaison exacte
    //     ne trouve jamais rien. Le `like` est la forme que Frappe emploie
    //     lui-même pour ce champ.
    const miennes = isManager ? [] : [["_assign", "like", `%${moi}%`]];

    const [retard, ouvertes] = await Promise.all([
      lire("Task", null, [
        ["status", "not in", ["Completed", "Cancelled", "Template"]],
        ["exp_end_date", "<", auj],
        ...miennes,
      ]),
      lire("Task", null, [
        ["status", "not in", ["Completed", "Cancelled", "Template"]],
        ...miennes,
      ]),
    ]);

    // ⚠️  LES DEUX ENSEMBLE, ET C'EST NÉCESSAIRE. « 0 en retard » veut dire
    //     « tout est à l'heure » OU « rien n'est planifié » — deux situations
    //     opposées que le seul compteur de retard ne distingue pas. Le second
    //     nombre tranche.
    const rienDuTout = ouvertes !== null && ouvertes.n === 0;

    metrics.push(
      carte({
        key: "gantt-retard",
        groupe: "Projets",
        label: isManager ? "Tâches en retard" : "Mes tâches en retard",
        href: "/gantt/taches",
        agg: rienDuTout ? null : retard,
        valeur: (a) => pluriel(a.n, "tâche"),
        indice: () =>
          ouvertes ? `sur ${pluriel(ouvertes.n, "tâche")} ouverte${ouvertes.n > 1 ? "s" : ""}` : undefined,
        vide: "Aucune tâche en retard",
        zeroEstUneReponse: true,
      }),
    );

    // Le cas « rien n'est planifié » est dit explicitement plutôt que déguisé en
    // « 0 en retard », qui se lirait comme une bonne nouvelle.
    if (rienDuTout) {
      metrics[metrics.length - 1] = {
        key: "gantt-retard",
        groupe: "Projets",
        label: isManager ? "Tâches en retard" : "Mes tâches en retard",
        href: "/gantt/taches",
        value: "—",
        hint: isManager ? "Aucune tâche planifiée" : "Aucune tâche ne vous est assignée",
        etat: "vide",
        action: isManager
          ? { libelle: "Créer une tâche", href: "/gantt/taches/nouveau" }
          : undefined,
      };
    }
  }

  // ── Messagerie ────────────────────────────────────────────────────────────
  //
  // Lue chez Frappe comme le reste, avec la session de l'appelant. Le
  // cloisonnement par boîte, lui, est celui de l'écran `/mail` : ce compteur ne
  // s'y substitue pas, il donne le volume.
  if (planAllows(session.plan, "mail")) {
    const recus = await lire("Communication", null, [
      ["communication_type", "=", "Communication"],
      ["communication_medium", "=", "Email"],
      ["sent_or_received", "=", "Received"],
      ["communication_date", ">=", ilYA7j],
    ]);

    metrics.push(
      carte({
        key: "mail-recus",
        groupe: "Messagerie",
        label: "Messages reçus",
        href: "/mail",
        agg: recus,
        valeur: (a) => pluriel(a.n, "message"),
        indice: () => "Sur les sept derniers jours",
        vide: "Aucun message reçu cette semaine",
        action: { libelle: "Ouvrir la messagerie", href: "/mail" },
      }),
    );
  }

  // ── Modules vendus mais sans source de données ────────────────────────────
  //
  // Déclarés explicitement plutôt que remplis d'un chiffre crédible.
  //
  // ⚠️  NØDE Mail et Sessions IA en sont SORTIS : ils étaient encore annoncés
  //     « pas encore mesurés » alors que les deux sont livrés et lus. Une liste
  //     d'attente qui ne se vide jamais finit par ne plus rien vouloir dire.
  const aVenir: Array<[string, string]> = [
    ["marketseek", "MarketSeek"],
    ["autopilot", "Autopilot"],
    ["growth", "Growth Engine"],
  ];
  for (const [feature, label] of aVenir) {
    if (planAllows(session.plan, feature as never)) notMeasuredYet.push(label);
  }

  // ── Sessions IA ───────────────────────────────────────────────────────────
  //
  // Lue dans NOTRE base : les comptes-rendus n'existent pas chez Frappe.
  //
  // ⚠️  LE DROIT DE LIRE EST CELUI DE L'ÉCRAN, PAS UNE SECONDE DÉFINITION.
  //     `peutLire` porte la règle du COFFRE — une session qu'une personne s'est
  //     enregistrée sur elle-même, que son Dirigeant lui-même ne lit pas, parce
  //     qu'un salarié détenant son propre entretien annuel détient une pièce
  //     opposable à son employeur.
  //
  //     La réécrire ici « à peu près » était mon premier réflexe, et la version
  //     approchée laissait fuir des sessions du coffre dans le compteur. Deux
  //     formulations d'une même règle de confidentialité, c'est une de trop :
  //     celle qui diverge est toujours la plus permissive.
  const sessions = planAllows(session.plan, "sessions")
    ? await withTenant(session.tenantId, async (tx) => {
        const { rows } = await tx.query<{ n: number; minutes: number }>(
          `SELECT count(*)::int AS n,
                  coalesce(round(sum(s.duree_ms) / 60000.0), 0)::int AS minutes
             FROM ia_sessions s
            WHERE s.created_at >= now() - interval '30 days'
              AND ${peutLire({ userId: session.userId, isManager }, 1)}`,
          [session.userId],
        );
        return rows[0] ?? { n: 0, minutes: 0 };
      }).catch(() => null)
    : null;

  if (planAllows(session.plan, "sessions")) {
    metrics.push(
      carte({
        key: "sessions-mois",
        groupe: "Sessions IA",
        label: "Réunions analysées",
        href: "/sessions",
        agg: sessions ? { n: sessions.n, somme: sessions.minutes } : null,
        valeur: (a) => pluriel(a.n, "réunion"),
        indice: (a) => `${nombre(a.somme)} minute${a.somme > 1 ? "s" : ""} sur 30 jours`,
        vide: "Aucune réunion enregistrée sur 30 jours",
        action: { libelle: "Enregistrer une réunion", href: "/sessions" },
      }),
    );
  }

  // ── Crédits ───────────────────────────────────────────────────────────────
  const credits = await withTenant(session.tenantId, async (tx) => {
    // Le salarié ne voit QUE sa propre consommation : la dépense des collègues
    // ne le regarde pas, et la lui montrer ne l'aiderait en rien.
    // ⚠️  UNE DÉPENSE, C'EST UN DÉBIT MOINS SON REMBOURSEMENT. Les trois
    //     requêtes ne comptaient que `delta < 0` : un tour rendu restait compté
    //     comme consommé, et un renouvellement de forfait — qui peut écrire un
    //     delta négatif — s'ajoutait à la « consommation ». Le total affiché
    //     dépassait donc ce que le solde avait réellement perdu (relevé le
    //     30/09/2026). On ne retient que les motifs de consommation, et l'on
    //     additionne les deltas tels quels : le remboursement se soustrait seul.
    const filtre = `reason ~ $1 AND created_at >= now() - interval '30 days'`;
    const filtrePersonne = isManager ? "" : "AND user_id = $2";
    const params = isManager ? [MOTIFS_DE_CONSOMMATION] : [MOTIFS_DE_CONSOMMATION, session.userId];

    const [total, parMotif, parPersonne] = await Promise.all([
      tx.query<{ total: number }>(
        `SELECT greatest(coalesce(-sum(delta), 0), 0)::int AS total
           FROM credit_transactions
          WHERE ${filtre} ${filtrePersonne}`,
        params,
      ),
      // ⚠️  `reason` porte « agent_erp », « assistant_crm », « atelier »,
      //     « chat »… On REGROUPE sur le logiciel, sinon la répartition compte
      //     une ligne par variante d'action et ne dit plus rien. Le regroupement
      //     vit dans `lib/credits/motifs` : le même que celui du journal.
      tx.query<{ reason: string; valeur: number }>(
        `SELECT reason, -sum(delta)::int AS valeur
           FROM credit_transactions
          WHERE ${filtre} ${filtrePersonne}
          GROUP BY reason`,
        params,
      ),
      // ⚠️  DIRIGEANT UNIQUEMENT. Un salarié n'a pas à savoir ce que consomment
      //     ses collègues : ce serait une mesure de leur activité, pas un
      //     indicateur de gestion. On ne le CALCULE pas — ce qui n'est pas
      //     envoyé ne peut pas fuiter par un outil de développement.
      isManager
        ? tx.query<{ libelle: string; valeur: number }>(
            `SELECT coalesce(u.full_name, u.email) AS libelle,
                    -sum(t.delta)::int AS valeur
               FROM credit_transactions t
               LEFT JOIN users u ON u.id = t.user_id
              WHERE t.reason ~ $1 AND t.created_at >= now() - interval '30 days'
                AND t.user_id IS NOT NULL
              GROUP BY 1 HAVING -sum(t.delta) > 0 ORDER BY 2 DESC LIMIT 8`,
            [MOTIFS_DE_CONSOMMATION],
          )
        : Promise.resolve({ rows: [] as { libelle: string; valeur: number }[] }),
    ]);

    // Les motifs d'un même logiciel, réunis ; ce qui a été entièrement rendu
    // disparaît de la répartition.
    const parLogicielBrut = new Map<string, number>();
    for (const l of parMotif.rows) {
      const cle = logicielDuMotif(l.reason);
      parLogicielBrut.set(cle, (parLogicielBrut.get(cle) ?? 0) + Number(l.valeur));
    }
    const parLogiciel = {
      rows: [...parLogicielBrut.entries()]
        .filter(([, valeur]) => valeur > 0)
        .map(([libelle, valeur]) => ({ libelle, valeur }))
        .sort((x, y) => y.valeur - x.valeur),
    };

    const part = (lignes: { libelle: string; valeur: number }[]): RepartitionLigne[] => {
      const somme = lignes.reduce((s, l) => s + l.valeur, 0);
      // Division par zéro : une liste vide rend une liste vide, pas des NaN.
      return somme === 0
        ? []
        : lignes.map((l) => ({ ...l, part: l.valeur / somme }));
    };

    return {
      spent30d: total.rows[0]?.total ?? 0,
      parLogiciel: part(parLogiciel.rows),
      parPersonne: part(parPersonne.rows),
    };
  });

  // ── Activité réelle ───────────────────────────────────────────────────────
  const activity: DashboardPayload["activity"] = [];

  if (planAllows(session.plan, "crm")) {
    const recent = await frappeRead<{
      data: Array<{ name: string; lead_name?: string; status?: string; modified: string }>;
    }>(
      frappeBase, site, sid,
      `/api/resource/CRM%20Lead?fields=${encodeURIComponent(
        JSON.stringify(["name", "lead_name", "status", "modified"]),
      )}&order_by=modified%20desc&limit_page_length=5`,
    );

    for (const lead of recent?.data ?? []) {
      activity.push({
        id: `lead-${lead.name}`,
        app: "CRM",
        title: lead.lead_name || lead.name,
        subtitle: lead.status ? `Statut : ${lead.status}` : undefined,
        at: lead.modified,
        href: "/crm",
      });
    }
  }

  return {
    role: isManager ? "manager" : "employee",
    plan: session.plan,
    planLabel: planOf(session.plan).labelFr,
    tenantName: session.tenantName,
    metrics,
    credits: {
      balance: session.creditsBalance,
      included: session.creditsIncluded,
      spent30d: credits.spent30d,
      parLogiciel: credits.parLogiciel,
      parPersonne: credits.parPersonne,
    },
    activity,
    notMeasuredYet,
  };
}
