import { Check, Hammer, Hourglass, LogIn, Plus } from "lucide-react";
import { FACTURE_ELECTRONIQUE } from "@/config/vitrine";
import { decrireEtat } from "@/lib/facturation-electronique/etats";

/**
 * Extraits du logiciel.
 *
 * ── Fidélité, et pourquoi elle n'est pas négociable ─────────────────────────
 *
 * Ces maquettes sont montrées à des prospects : elles doivent reproduire des
 * écrans qui EXISTENT. Chaque colonne, chaque onglet, chaque libellé ci-dessous
 * est relevé dans `config/erp.ts` et `config/gantt.ts` — pas inventé.
 *
 * Une capture embellie est un mensonge à retardement : le client la découvre le
 * jour où il ouvre le produit, et c'est le seul moment où il ne faut pas le
 * décevoir.
 *
 * ⚠️  Reconstruites en HTML plutôt que photographiées : une vraie capture
 *     contiendrait les données d'un client. Les valeurs affichées ici sont
 *     fictives et le paraissent — noms d'entreprises génériques, montants ronds.
 *
 * ⚠️  Avant de modifier une colonne ici, vérifier qu'elle existe toujours dans
 *     le registre. Une vitrine qui dérive du produit est pire qu'une vitrine
 *     pauvre.
 */

/** Pastille d'état, reprise du kit ERP. */
function Etat({
  libelle,
  ton,
}: {
  libelle: string;
  ton: "attente" | "ok" | "brouillon";
}) {
  const classes =
    ton === "ok"
      ? "bg-[color-mix(in_oklab,var(--color-accent)_12%,transparent)] text-accent"
      : ton === "attente"
        ? "bg-[var(--color-surface-2)] text-ink-muted"
        : "bg-[var(--color-surface-2)] text-ink-faint";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${classes}`}
    >
      {libelle}
    </span>
  );
}

/** Châssis commun : barre de fenêtre, pour situer qu'il s'agit d'un écran. */
function Chassis({
  titre,
  children,
  className = "",
}: {
  titre: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    // ── `aria-hidden` : ce sont des IMAGES, pas des données ─────────────────
    //
    // Un lecteur d'écran annonçait « SAL-QTN-2026-00014, Atelier du Pont,
    // 2 223,00 € » comme s'il s'agissait de vrais devis. Le rôle `img` et le
    // libellé portent le sens ; le tableau lui-même n'a pas à être épelé.
    <div
      role="img"
      aria-label={`Aperçu de l'écran « ${titre} » du logiciel`}
      className={`max-w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-ecran)] ${className}`}
    >
      <div aria-hidden>
        <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5">
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="ml-2 text-[11px] font-medium text-ink-faint">
            {titre}
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Liste des devis.
 *
 * Colonnes exactes du registre : N°, Client, Date, Valable jusqu'au, État,
 * Montant. Onglets exacts : Tous, Brouillons, En attente, Acceptés, Perdus,
 * Annulés.
 */
export function EcranDevis({ className = "" }: { className?: string }) {
  const lignes = [
    {
      n: "SAL-QTN-2026-00014",
      c: "Atelier du Pont",
      d: "01/09/2026",
      v: "01/10/2026",
      e: "Envoyé",
      t: "attente" as const,
      m: "2 223,00 €",
    },
    {
      n: "SAL-QTN-2026-00013",
      c: "Menuiserie Lefort",
      d: "28/08/2026",
      v: "27/09/2026",
      e: "Accepté",
      t: "ok" as const,
      m: "8 940,00 €",
    },
    {
      n: "SAL-QTN-2026-00012",
      c: "Garage Central",
      d: "26/08/2026",
      v: "25/09/2026",
      e: "Accepté",
      t: "ok" as const,
      m: "1 150,00 €",
    },
    {
      n: "SAL-QTN-2026-00011",
      c: "Cabinet Vasseur",
      d: "24/08/2026",
      v: "23/09/2026",
      e: "Brouillon",
      t: "brouillon" as const,
      m: "4 380,00 €",
    },
  ];

  return (
    <Chassis titre="Devis" className={className}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        {/* Les SIX onglets du registre, pas cinq. Et rien d'autre : la liste
            n'offre ni recherche, ni filtre de période, ni pagination. */}
        <div className="flex flex-wrap gap-1">
          {[
            "Tous",
            "Brouillons",
            "En attente",
            "Acceptés",
            "Perdus",
            "Annulés",
          ].map((o, i) => (
            <span
              key={o}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                i === 0 ? "bg-ink text-white" : "text-ink-muted"
              }`}
            >
              {o}
            </span>
          ))}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white">
          <Plus className="size-3" />
          Nouveau
        </span>
      </div>

      {/* `overflow-x-auto` sur le tableau, jamais sur la page : une maquette
          trop large doit défiler DANS son cadre, pas pousser le corps du
          document de côté. */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-faint">
              <th className="px-4 py-2 font-semibold">N°</th>
              <th className="px-4 py-2 font-semibold">Client</th>
              <th className="hidden px-4 py-2 font-semibold sm:table-cell">
                Date
              </th>
              <th className="hidden px-4 py-2 font-semibold md:table-cell">
                Valable jusqu&apos;au
              </th>
              <th className="px-4 py-2 font-semibold">État</th>
              <th className="px-4 py-2 text-right font-semibold">Montant</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.n} className="border-b border-line last:border-0">
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-ink-muted">
                  {l.n}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] font-medium text-ink">
                  {l.c}
                </td>
                <td className="hidden px-4 py-2.5 text-[12px] text-ink-muted sm:table-cell">
                  {l.d}
                </td>
                <td className="hidden px-4 py-2.5 text-[12px] text-ink-muted md:table-cell">
                  {l.v}
                </td>
                <td className="px-4 py-2.5">
                  <Etat libelle={l.e} ton={l.t} />
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right text-[12px] font-semibold tabular-nums text-ink">
                  {l.m}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Chassis>
  );
}

/**
 * Formulaire d'un devis : lignes d'articles et totaux.
 *
 * Colonnes de ligne exactes : Article, Qté, Prix unit., Remise %. Les totaux
 * reprennent le calcul réel — la remise s'applique au prix de liste, la TVA au
 * montant remisé.
 */
export function EcranLignes({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="SAL-QTN-2026-00014 — Atelier du Pont" className={className}>
      <div className="px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
          Lignes du devis
        </p>
        <table className="mt-2 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-faint">
              <th className="py-1.5 font-semibold">Article</th>
              <th className="py-1.5 text-right font-semibold">Qté</th>
              <th className="py-1.5 text-right font-semibold">Prix unit.</th>
              <th className="py-1.5 text-right font-semibold">Remise %</th>
            </tr>
          </thead>
          <tbody>
            {[
              { a: "Prestation — étude", q: "7", p: "150,00", r: "0" },
              { a: "Prestation — pose", q: "9", p: "95,00", r: "6" },
            ].map((l) => (
              <tr key={l.a} className="border-b border-line last:border-0">
                <td className="py-2 text-[12px] text-ink">{l.a}</td>
                <td className="py-2 text-right text-[12px] tabular-nums text-ink-muted">
                  {l.q}
                </td>
                <td className="py-2 text-right text-[12px] tabular-nums text-ink-muted">
                  {l.p} €
                </td>
                <td className="py-2 text-right text-[12px] tabular-nums text-ink-muted">
                  {l.r} %
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Trois totaux : c'est la FICHE d'un devis enregistré. L'écran de
            SAISIE, lui, n'affiche que « Total HT » — ne pas confondre les deux. */}
        <div className="mt-3 flex justify-end">
          <dl className="w-56 space-y-1 text-[12px]">
            <div className="flex justify-between">
              <dt className="text-ink-muted">Total HT</dt>
              <dd className="tabular-nums text-ink">1 852,50 €</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-muted">TVA 20 %</dt>
              <dd className="tabular-nums text-ink">370,50 €</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-1">
              <dt className="font-semibold text-ink">Total TTC</dt>
              <dd className="font-semibold tabular-nums text-ink">
                2 223,00 €
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11px] font-medium text-white">
            <Check className="size-3" />
            Convertir en facture
          </span>
          <span className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-ink-muted">
            Envoyer le devis par e-mail
          </span>
        </div>
      </div>
    </Chassis>
  );
}

/**
 * Planning de projets.
 *
 * Champs exacts du registre Gantt : Projet, État, Début, Fin, Avancement.
 */
export function EcranPlanning({ className = "" }: { className?: string }) {
  const taches = [
    { n: "Étude et relevés", d: 0, l: 26, av: 100 },
    { n: "Commande matière", d: 22, l: 18, av: 100 },
    { n: "Fabrication", d: 38, l: 34, av: 55 },
    { n: "Pose sur site", d: 68, l: 24, av: 0 },
    { n: "Réception client", d: 90, l: 8, av: 0 },
  ];

  return (
    <Chassis titre="Planning — Atelier du Pont" className={className}>
      <div className="px-4 py-3">
        <div className="mb-2 flex gap-6 text-[10px] uppercase tracking-wider text-ink-faint">
          <span>Sept.</span>
          <span>Oct.</span>
          <span>Nov.</span>
          <span>Déc.</span>
        </div>
        <div className="space-y-2">
          {taches.map((t) => (
            <div key={t.n} className="flex items-center gap-3">
              <span className="w-32 shrink-0 truncate text-[11px] text-ink-muted">
                {t.n}
              </span>
              <div className="relative h-4 flex-1 rounded bg-surface-2">
                <div
                  className="absolute inset-y-0 rounded bg-accent/25"
                  style={{ left: `${t.d}%`, width: `${t.l}%` }}
                >
                  {/* La part accomplie remplit la barre : l'avancement se lit
                      sans avoir à comparer deux colonnes de chiffres. */}
                  <div
                    className="h-full rounded bg-accent"
                    style={{ width: `${t.av}%` }}
                  />
                </div>
              </div>
              <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-ink-faint">
                {t.av} %
              </span>
            </div>
          ))}
        </div>
      </div>
    </Chassis>
  );
}

/** Tableau de bord : les deux cartes réellement présentes. */
export function EcranTableauBord({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="Tableau de bord" className={className}>
      <div className="grid grid-cols-2 gap-3 p-4">
        {[
          { l: "À encaisser", v: "24 380 €", s: "6 factures ouvertes" },
          { l: "En retard", v: "3 150 €", s: "1 facture échue" },
        ].map((c) => (
          <div
            key={c.l}
            className="rounded-xl border border-line bg-canvas p-3"
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
              {c.l}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
              {c.v}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-faint">{c.s}</p>
          </div>
        ))}
      </div>
    </Chassis>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
 * Les extraits ajoutés le 6 septembre 2026, avec les modules livrés depuis.
 *
 * Même règle que ci-dessus : chaque colonne, chaque libellé, chaque bouton est
 * relevé dans le registre ou dans l'écran réel (`config/crm.ts`, `config/rh.ts`,
 * `components/mail/*`, `components/sessions/fiche-session.tsx`,
 * `app/autopilot/taches/page.tsx`, `app/pointage/page.tsx`). Les données sont
 * fictives et le paraissent.
 * ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Tableau des affaires du CRM.
 *
 * Colonnes exactes de `ETATS_AFFAIRE` ; carte exacte du kanban : entreprise
 * (titre), prochaine étape (sous-titre), montant attendu, échéance. L'en-tête
 * de colonne porte le nombre de cartes et le total, comme dans `KanbanErp`.
 */
export function EcranAffaires({ className = "" }: { className?: string }) {
  const colonnes: Array<{
    l: string;
    cartes: Array<{ e: string; s: string; m: string; d: string }>;
  }> = [
    {
      l: "Qualification",
      cartes: [
        { e: "Menuiserie Lefort", s: "Rappeler après le salon", m: "6 400 €", d: "30/09/2026" },
        { e: "Garage Central", s: "Visite de l'atelier", m: "2 900 €", d: "15/10/2026" },
      ],
    },
    {
      l: "Proposition",
      cartes: [{ e: "Atelier du Pont", s: "Devis envoyé, relancer jeudi", m: "12 500 €", d: "24/09/2026" }],
    },
    {
      l: "Négociation",
      cartes: [{ e: "Cabinet Vasseur", s: "Remise à discuter", m: "8 940 €", d: "18/09/2026" }],
    },
    {
      l: "Prête à conclure",
      cartes: [{ e: "Boulangerie Moreau", s: "Signature prévue lundi", m: "3 150 €", d: "10/09/2026" }],
    },
  ];

  return (
    <Chassis titre="Affaires — Tableau" className={className}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="flex gap-1">
          {["Liste", "Tableau"].map((o, i) => (
            <span
              key={o}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                i === 1 ? "bg-ink text-white" : "text-ink-muted"
              }`}
            >
              {o}
            </span>
          ))}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white">
          <Plus className="size-3" />
          Nouvelle affaire
        </span>
      </div>
      {/* Défilement DANS le cadre : sept colonnes ne tiennent pas en largeur,
          et c'est déjà ainsi dans le produit. */}
      <div className="overflow-x-auto">
        <div className="flex min-w-[640px] gap-3 p-3">
          {colonnes.map((c) => {
            const total = c.cartes.reduce(
              (s, x) => s + Number(x.m.replace(/[^\d]/g, "")),
              0,
            );
            return (
              <div key={c.l} className="w-40 shrink-0">
                <p className="mb-2 truncate text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                  {c.l} · {c.cartes.length} ·{" "}
                  {total.toLocaleString("fr-FR")} €
                </p>
                <div className="space-y-2">
                  {c.cartes.map((k) => (
                    <div
                      key={k.e}
                      className="rounded-lg border border-line bg-canvas p-2.5"
                    >
                      <p className="truncate text-[12px] font-medium text-ink">
                        {k.e}
                      </p>
                      <p className="truncate text-[11px] text-ink-muted">{k.s}</p>
                      <p className="mt-1 text-[12px] font-semibold tabular-nums text-ink">
                        {k.m}
                      </p>
                      <p className="text-[10px] text-ink-faint">échéance {k.d}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="w-28 shrink-0 opacity-50">
            <p className="mb-2 truncate text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
              Gagnée · 3
            </p>
            <div className="h-16 rounded-lg border border-dashed border-line" />
          </div>
        </div>
      </div>
    </Chassis>
  );
}

/**
 * Liste des salariés.
 *
 * Colonnes exactes du registre RH : Nom, Poste, Service, Entrée, Statut.
 */
export function EcranSalaries({ className = "" }: { className?: string }) {
  const lignes = [
    { n: "Claire Martin", p: "Chargée d'affaires", s: "Commercial", e: "03/02/2020", st: "Actif" },
    { n: "Karim Benali", p: "Chef d'atelier", s: "Production", e: "16/09/2019", st: "Actif" },
    { n: "Léa Fontaine", p: "Assistante de gestion", s: "Administration", e: "12/01/2024", st: "Actif" },
    { n: "Thomas Roux", p: "Opérateur", s: "Production", e: "01/07/2026", st: "Actif" },
  ];
  return (
    <Chassis titre="Salariés" className={className}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <span className="text-[11px] text-ink-muted">4 salariés</span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white">
          <Plus className="size-3" />
          Nouveau salarié
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-faint">
              <th className="px-4 py-2 font-semibold">Nom</th>
              <th className="px-4 py-2 font-semibold">Poste</th>
              <th className="hidden px-4 py-2 font-semibold sm:table-cell">Service</th>
              <th className="hidden px-4 py-2 font-semibold xl:table-cell">Entrée</th>
              <th className="px-4 py-2 font-semibold">Statut</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.n} className="border-b border-line last:border-0">
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] font-medium text-ink">
                  {l.n}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] text-ink-muted">{l.p}</td>
                <td className="hidden whitespace-nowrap px-4 py-2.5 text-[12px] text-ink-muted sm:table-cell">
                  {l.s}
                </td>
                <td className="hidden px-4 py-2.5 text-[12px] text-ink-muted xl:table-cell">{l.e}</td>
                <td className="px-4 py-2.5">
                  <Etat libelle={l.st} ton="ok" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Chassis>
  );
}

/**
 * La messagerie : le rail des boîtes et la liste des messages.
 *
 * Libellés exacts de `rail-boites.tsx` ; ligne exacte de `liste-messages.tsx` :
 * expéditeur, heure, objet, puis « pièce jointe » et « rattaché » quand le
 * message porte un fichier ou renvoie à un document.
 */
export function EcranMessagerie({ className = "" }: { className?: string }) {
  const rail = [
    { l: "Boîte de réception", actif: true },
    { l: "Messages suivis" },
    { l: "Messages envoyés" },
    { l: "Corbeille" },
    { l: "Indésirables" },
  ];
  const messages = [
    { de: "Atelier du Pont", h: "09:41", o: "Re : Devis SAL-QTN-2026-00014", pj: false, doc: true },
    { de: "Menuiserie Lefort", h: "08:12", o: "Plans pour la commande de septembre", pj: true, doc: false },
    { de: "Garage Central", h: "hier", o: "Facture réglée ce matin", pj: false, doc: true },
    { de: "Cabinet Vasseur", h: "hier", o: "Rendez-vous de jeudi", pj: false, doc: false },
  ];
  return (
    <Chassis titre="Messagerie — contact@" className={className}>
      <div className="grid grid-cols-[132px_1fr]">
        <div className="border-r border-line bg-canvas p-2">
          <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
            Toutes
          </p>
          {rail.map((r) => (
            <p
              key={r.l}
              className={`truncate rounded-md px-2 py-1 text-[11px] ${
                r.actif ? "bg-surface font-medium text-ink" : "text-ink-muted"
              }`}
            >
              {r.l}
            </p>
          ))}
        </div>
        <ul>
          {messages.map((m, i) => (
            <li
              key={m.o}
              className={`border-b border-line px-3 py-2 last:border-0 ${
                i === 0 ? "bg-accent-soft/60" : ""
              }`}
            >
              <div className="flex items-baseline gap-2">
                <span
                  className={`min-w-0 flex-1 truncate text-[12px] ${
                    i === 0 ? "font-medium text-ink" : "text-ink"
                  }`}
                >
                  {m.de}
                </span>
                <span className="shrink-0 text-[10px] tabular-nums text-ink-faint">{m.h}</span>
              </div>
              <p className="truncate text-[11px] text-ink-muted">{m.o}</p>
              {m.pj || m.doc ? (
                <p className="mt-0.5 flex gap-2 text-[10px] text-ink-faint">
                  {m.pj ? <span>pièce jointe</span> : null}
                  {m.doc ? (
                    <span className="text-[var(--color-accent-strong)]">rattaché</span>
                  ) : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </Chassis>
  );
}

/**
 * NØDE Discussions (23/10/2026) : la liste des discussions, chacune avec son
 * projet, et le fil de celle qui est ouverte. Données fictives.
 */
export function EcranDiscussion({ className = "" }: { className?: string }) {
  const discussions = [
    { t: "Chantier Dupont — toiture", p: "Chantier Dupont", c: "#d9480f", actif: true },
    { t: "Devis mairie de Bayeux", p: "Rénovation école", c: "#5f3dc4" },
    { t: "Toute l'équipe", p: "Tout le monde", c: "#0b7285" },
  ];
  const fil = [
    { de: "Karim B.", h: "09:40", m: "Les tuiles arrivent jeudi matin." },
    { de: "Julie M.", h: "09:42", m: "Parfait, je préviens M. Dupont. On attaque vendredi ?" },
    { de: "Sophie L.", h: "10:05", m: "Oui, je réserve l'échafaudage." },
  ];
  return (
    <Chassis titre="Discussions" className={className}>
      <div className="grid grid-cols-[150px_1fr]">
        <div className="space-y-1 border-r border-line bg-canvas p-2">
          <p className="rounded-md bg-[var(--color-accent)] px-2 py-1 text-center text-[10px] font-semibold text-white">
            + Nouvelle discussion
          </p>
          {discussions.map((d) => (
            <div key={d.t} className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 ${d.actif ? "bg-surface" : ""}`}>
              <span className="grid size-5 shrink-0 place-items-center rounded-md text-[9px] font-semibold text-white" style={{ background: d.c }}>
                {d.t[0]}
              </span>
              <span className="min-w-0">
                <span className={`block truncate text-[10.5px] ${d.actif ? "font-medium text-ink" : "text-ink"}`}>{d.t}</span>
                <span className="block truncate text-[9px] text-ink-faint">{d.p}</span>
              </span>
            </div>
          ))}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11.5px] font-semibold text-ink">Chantier Dupont — toiture</span>
              <span className="block truncate text-[9.5px] text-ink-muted">Projet : Chantier Dupont · 3 personnes</span>
            </span>
          </div>
          <ul className="space-y-1.5 px-3 py-2">
            {fil.map((f) => (
              <li key={f.h}>
                <p className="flex items-baseline gap-1.5">
                  <span className="text-[10.5px] font-semibold text-ink">{f.de}</span>
                  <span className="text-[9px] tabular-nums text-ink-faint">{f.h}</span>
                </p>
                <p className="text-[11px] leading-snug text-ink">{f.m}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Chassis>
  );
}

/**
 * Compte rendu d'une réunion.
 *
 * Sections et colonnes de `config/sessions.ts` pour le type « réunion » :
 * « Décisions actées » (Décision, Contexte) et « Actions à mener » (Action, Type,
 * Responsable, Échéance). Le type range l'action — tâche, relance, message,
 * devis — et dit où elle s'ouvre. La citation sous la première colonne est
 * celle que le produit affiche : retrouvée dans la transcription, avec son
 * auteur.
 */
export function EcranCompteRendu({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="Réunion du 4 septembre — compte rendu" className={className}>
      <div className="px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
          Décisions actées
        </p>
        <table className="mt-1.5 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-faint">
              <th className="py-1.5 pr-3 font-semibold">Décision</th>
              <th className="hidden py-1.5 font-semibold sm:table-cell">Contexte</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line">
              <td className="py-2 pr-3 align-top text-[12px] text-ink">
                Passer la commande de matière avant le 15
                <span className="mt-0.5 block text-[10px] italic text-ink-muted">
                  « on commande avant le quinze, sinon on perd deux semaines » — Karim
                </span>
              </td>
              <td className="hidden py-2 align-top text-[12px] text-ink-muted sm:table-cell">
                Délai fournisseur de trois semaines
              </td>
            </tr>
          </tbody>
        </table>

        <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
          Actions à mener
        </p>
        <table className="mt-1.5 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-faint">
              <th className="py-1.5 pr-3 font-semibold">Action</th>
              <th className="py-1.5 pr-3 font-semibold">Type</th>
              <th className="py-1.5 pr-3 font-semibold">Responsable</th>
              <th className="hidden py-1.5 font-semibold sm:table-cell">Échéance</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {[
              { a: "Relancer le devis de l'Atelier du Pont", t: "Relance", r: "Claire", e: "jeudi" },
              { a: "Préparer le plan de pose", t: "Tâche", r: "Karim", e: "fin de semaine" },
            ].map((l) => (
              <tr key={l.a} className="border-b border-line last:border-0">
                <td className="py-2 pr-3 align-top text-[12px] text-ink">{l.a}</td>
                <td className="py-2 pr-3 align-top">
                  <span className="whitespace-nowrap rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                    {l.t}
                  </span>
                </td>
                <td className="py-2 pr-3 align-top text-[12px] text-ink-muted">{l.r}</td>
                <td className="hidden py-2 align-top text-[12px] text-ink-muted sm:table-cell">
                  {l.e}
                </td>
                <td className="py-2 text-right align-top">
                  <span className="whitespace-nowrap rounded-lg border border-line px-2 py-1 text-[10px] font-medium text-ink-muted">
                    Ouvrir
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Chassis>
  );
}

/**
 * Une automatisation, telle que la carte de `/autopilot/taches` la montre :
 * l'action, le nom, la fréquence dite en français, la prochaine exécution, qui
 * l'a programmée, et la dernière exécution avec son résumé.
 */
export function EcranAutomatisation({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="Automatisations" className={className}>
      <div className="p-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                Alerter sur les factures en retard
              </span>
              <p className="mt-1.5 text-[13px] font-semibold text-ink">Relance du lundi</p>
            </div>
            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              Actif
            </span>
          </div>

          <dl className="mt-3 space-y-1 rounded-lg border border-line bg-canvas p-3 text-[11px]">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Fréquence</dt>
              <dd className="font-medium text-ink">Tous les lundis à 08:00</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Prochaine exécution</dt>
              <dd className="font-medium text-amber-700">14 sept. 2026, 08:00</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Programmée par</dt>
              <dd className="text-ink">Claire Martin</dd>
            </div>
          </dl>

          <div className="mt-3 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Réussie
              </span>
              <span className="text-ink-muted">7 sept. 2026, 08:00</span>
            </div>
            <p className="mt-1 text-ink-muted">2 factures en retard (3 150,00 €) signalées</p>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[10px] text-ink-faint">
            <span>1 crédit par exécution · plafond 50/jour</span>
            <span className="font-medium text-ink-muted">Historique</span>
          </div>
        </div>
      </div>
    </Chassis>
  );
}

/**
 * Une étude de marché terminée : la section « Le marché » avec ses références
 * [n], deux chiffres de son tableau, et le pied « Sources consultées ». Les
 * libellés sont ceux de `components/marketseek/fiche-etude.tsx`.
 */
export function EcranEtude({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="Étude — Fenêtres aluminium sur mesure" className={className}>
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13px] font-semibold text-ink">Fenêtres aluminium sur mesure</p>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            Terminée
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-ink-muted">Normandie · 8 étapes · 24 sources consultées</p>

        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-ink">Le marché</p>
            <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
              Sources solides · 8 sources
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink">
            Le marché français des fenêtres a reculé de <b>9 %</b> en 2024
            <sup className="ml-0.5 text-accent">3</sup>, à <b>9 millions</b>
            {" "}d&apos;unités<sup className="ml-0.5 text-accent">3</sup>. La rénovation
            résiste, portée par MaPrimeRénov&apos;<sup className="ml-0.5 text-accent">1</sup>.
          </p>
          <div className="mt-2 grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 rounded-lg border border-line bg-canvas p-2 text-[10px]">
            <span className="font-semibold uppercase tracking-wider text-ink-faint">Chiffre</span>
            <span className="text-right font-semibold uppercase tracking-wider text-ink-faint">Valeur</span>
            <span className="text-right font-semibold uppercase tracking-wider text-ink-faint">Source</span>
            <span className="text-ink">Fenêtres vendues en France, 2024</span>
            <span className="text-right font-semibold tabular-nums text-ink">9 millions</span>
            <span className="text-right text-accent">[3]</span>
            <span className="text-ink">Dossiers MaPrimeRénov&apos; fenêtres, 2024</span>
            <span className="text-right font-semibold tabular-nums text-ink">17 200</span>
            <span className="text-right text-accent">[1]</span>
          </div>
          <p className="mt-2 text-[10px] text-ink-muted">
            <span className="font-semibold text-ink">Non établi par les sources : </span>
            volumes par département · parts de marché par matériau
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[10px] text-ink-faint">
          <span>Sources consultées · [1] ufme.fr · [3] elcia.com</span>
          <span className="font-medium text-ink-muted">Exporter en PDF</span>
        </div>
      </div>
    </Chassis>
  );
}

/**
 * Une séquence Growth Engine active : ses compteurs et ses destinataires, avec
 * les états exacts de `components/growth/fiche-sequence.tsx`.
 */
export function EcranSequence({ className = "" }: { className?: string }) {
  const lignes = [
    { email: "c.martin@atelierdupont.fr", qui: "Claire Martin · Atelier du Pont", etape: "2/3", etat: "En cours", ton: "amber" },
    { email: "p.durand@menuiserie-durand.fr", qui: "Paul Durand · Menuiserie Durand", etape: "1/3", etat: "A répondu", ton: "emerald" },
    { email: "contact@sarl-lemoine.fr", qui: "SARL Lemoine", etape: "3/3", etat: "Arrêté : devis accepté", ton: "slate" },
  ];
  return (
    <Chassis titre="Séquence — Relance des devis sans réponse" className={className}>
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13px] font-semibold text-ink">Relance des devis sans réponse</p>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            Active
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-ink-muted">Devis sans réponse · 3 messages · depuis contact@atelierdupont.fr</p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            ["Inscrits", "24"],
            ["Messages envoyés", "31"],
            ["Réponses", "6"],
          ].map(([l, v]) => (
            <div key={l} className="rounded-lg border border-line bg-canvas p-2.5">
              <p className="text-[9px] font-semibold uppercase tracking-wider text-ink-faint">{l}</p>
              <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">{v}</p>
            </div>
          ))}
        </div>

        <div className="mt-3 overflow-hidden rounded-xl border border-line">
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-line bg-surface-2 px-3 py-1.5 text-[9px] font-semibold uppercase tracking-wider text-ink-faint">
            <span>Destinataire</span>
            <span>Étape</span>
            <span>État</span>
          </div>
          {lignes.map((r) => (
            <div key={r.email} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 border-b border-line px-3 py-2 text-[11px] last:border-0">
              <div className="min-w-0">
                <p className="truncate text-ink">{r.email}</p>
                <p className="truncate text-[10px] text-ink-faint">{r.qui}</p>
              </div>
              <span className="tabular-nums text-ink-muted">{r.etape}</span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  r.ton === "emerald"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : r.ton === "amber"
                      ? "border-amber-200 bg-amber-50 text-amber-700"
                      : "border-line bg-canvas text-ink-muted"
                }`}
              >
                {r.etat}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[10px] text-ink-faint">
          <span>9 h – 18 h, lun.–ven. · 30 par jour au plus · 1 crédit par message</span>
          <span className="font-medium text-ink-muted">Mettre en pause</span>
        </div>
      </div>
    </Chassis>
  );
}

/**
 * La borne de pointage, à son premier écran : « Que voulez-vous pointer ? »
 * et les trois registres, avec les phrases exactes de `app/pointage/page.tsx`.
 */
export function EcranBorne({ className = "" }: { className?: string }) {
  const tuiles = [
    { t: "Présence", d: "Votre arrivée ou votre départ.", I: LogIn },
    { t: "Production", d: "Votre temps sur une production, et les pièces faites.", I: Hammer },
    { t: "Temps masqué", d: "La machine tourne seule, sans vous. Début et fin, rien d'autre.", I: Hourglass },
  ];
  return (
    <Chassis titre="Borne — entrée de l'atelier" className={className}>
      <div className="p-5">
        <p className="text-center text-[14px] text-ink-muted">Que voulez-vous pointer ?</p>
        <div className="mt-4 grid gap-2.5">
          {tuiles.map((x) => (
            <div
              key={x.t}
              className="flex items-center gap-3 rounded-xl border border-line bg-canvas px-4 py-3"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted">
                <x.I className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">{x.t}</p>
                <p className="truncate text-[11px] text-ink-muted">{x.d}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-[10px] text-ink-faint">
          Aucun clavier, aucune session — un code de 2 à 6 chiffres
        </p>
      </div>
    </Chassis>
  );
}

/**
 * Le panneau « Facturation électronique » de la fiche d'une facture de vente.
 *
 * Fidèle à `components/erp/facturation-electronique.tsx` : le titre, la phrase
 * de description, la ligne « N° … chez la plateforme », puis la frise — une
 * étape par ligne, l'heure devant, le libellé derrière.
 *
 * ⚠️  Les libellés ne sont PAS écrits ici : ce sont des codes
 *     (`FACTURE_ELECTRONIQUE.etapesExtrait`) traduits par `decrireEtat`, la
 *     fonction même qui sert l'écran réel. Renommer une étape dans le produit
 *     la renomme sur la page ; un code inconnu fait échouer `npm test`.
 */
export function EcranFactureElectronique({ className = "" }: { className?: string }) {
  const etapes = FACTURE_ELECTRONIQUE.etapesExtrait;
  const derniere = decrireEtat(etapes[etapes.length - 1].code);
  return (
    <Chassis titre="ACC-SINV-2026-00014 — Atelier du Pont" className={className}>
      <div className="px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-ink">Facturation électronique</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
              Transmise par la plateforme agréée. Les étapes se mettent à jour toutes les
              quelques minutes.
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--color-ok)]/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--color-ok)]">
            {derniere.libelle}
          </span>
        </div>

        <p className="mt-3 text-[11.5px] text-ink-muted">
          N° 626579 chez la plateforme · ACC-SINV-2026-00014
        </p>
        <ol className="mt-2 space-y-1.5 border-t border-line pt-2.5">
          {etapes.map((e) => (
            <li key={e.code} className="flex items-baseline gap-2 text-[12px]">
              <span className="w-[92px] shrink-0 tabular-nums text-ink-faint">{e.quand}</span>
              <span className="text-ink">{decrireEtat(e.code).libelle}</span>
            </li>
          ))}
        </ol>
      </div>
    </Chassis>
  );
}

/**
 * La liste « Factures reçues » de Paramètres → Facturation électronique.
 *
 * Fidèle à `components/settings/facturation-electronique.tsx` : le numéro, la
 * pastille, la ligne « fournisseur · date · montant », puis la phrase qui dit
 * où la facture a été rangée — mot pour mot celle de l'écran.
 */
export function EcranFacturesRecues({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="Paramètres — Facturation électronique" className={className}>
      <div className="px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
          Factures reçues
        </p>
        <ul className="mt-1 divide-y divide-line">
          {[
            { n: "F-2026-0918", t: "Menuiserie Delaunay", d: "17 sept. 2026", m: "1 440,00 €", doc: "ACC-PINV-2026-00007" },
            { n: "FA-24071", t: "Quincaillerie Lebrun", d: "15 sept. 2026", m: "318,40 €", doc: "ACC-PINV-2026-00006" },
          ].map((f) => (
            <li key={f.n} className="py-2.5">
              <p className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-ink">
                {f.n}
                <span className="inline-flex items-center rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-ink">
                  {decrireEtat("api:received").libelle}
                </span>
              </p>
              <p className="mt-0.5 text-[11.5px] text-ink-muted">
                {f.t} · {f.d} · {f.m}
              </p>
              <p className="mt-0.5 text-[11.5px] text-ink-muted">
                Rangée dans vos achats : {f.doc}, en brouillon tant que vous ne l&apos;avez pas
                validée.
              </p>
            </li>
          ))}
        </ul>
      </div>
    </Chassis>
  );
}


/* ═══════════════════════════════════════════════════════════════════════════
 * Les extraits ajoutés le 16 octobre 2026, pour les pages de chaque logiciel.
 *
 * Même règle : chaque libellé est relevé dans l'écran réel — la GPAO
 * (`components/erp/gpao/pilotage.tsx`, `besoins.tsx`), les marchés publics
 * (`components/crm/marches/marches-publics.tsx`, `annonce-carte.tsx`,
 * `lib/marches/affichage.ts`), le registre (`components/crm/registre-de-la-fiche.tsx`).
 * Les données sont fictives et le paraissent.
 * ═══════════════════════════════════════════════════════════════════════════ */

/** Une tuile chiffrée, comme `StatTile` du kit ERP. */
function Tuile({ l, v, s, ton = "neutre" }: { l: string; v: string; s?: string; ton?: "neutre" | "danger" | "warn" }) {
  const couleur = ton === "danger" ? "text-[var(--color-danger)]" : ton === "warn" ? "text-[var(--color-warn)]" : "text-ink";
  return (
    <div className="min-w-0 rounded-xl border border-line bg-canvas p-2.5">
      <p className="truncate text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">{l}</p>
      <p className={`mt-0.5 text-[16px] font-semibold tabular-nums ${couleur}`}>{v}</p>
      {s ? <p className="truncate text-[10px] text-ink-faint">{s}</p> : null}
    </div>
  );
}

/** Les onglets d'un écran : le premier actif. */
function Onglets({ libelles, actif = 0 }: { libelles: string[]; actif?: number }) {
  return (
    <div className="flex flex-wrap gap-1">
      {libelles.map((o, i) => (
        <span
          key={o}
          className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${i === actif ? "bg-accent text-white" : "text-ink-muted"}`}
        >
          {o}
        </span>
      ))}
    </div>
  );
}

/**
 * Le pilotage de l'atelier, onglet « Planning » : les quatre tuiles, les trois
 * onglets, une barre par ordre de fabrication (désignation × quantité, puis
 * « numéro · client »), colorée par son retard, et la légende.
 */
export function EcranAtelier({ className = "" }: { className?: string }) {
  const ordres = [
    { d: "Bride Ø120", q: 40, n: "MFG-WO-2026-00031", c: "Atelier du Pont", debut: 2, long: 34, av: 60, ton: "danger", promise: 30 },
    { d: "Support moteur", q: 120, n: "MFG-WO-2026-00032", c: "Garage Central", debut: 18, long: 30, av: 25, ton: "warn", promise: 52 },
    { d: "Axe de pompe", q: 60, n: "MFG-WO-2026-00033", c: "Menuiserie Lefort", debut: 40, long: 26, av: 0, ton: "ok", promise: 82 },
    { d: "Platine percée", q: 200, n: "MFG-WO-2026-00034", c: "Cabinet Vasseur", debut: 58, long: 30, av: 0, ton: "ok", promise: 95 },
  ] as const;
  const barre = { danger: "bg-[var(--color-danger)]", warn: "bg-[var(--color-warn)]", ok: "bg-sky-500" } as const;
  return (
    <Chassis titre="Pilotage de l'atelier" className={className}>
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
        <Tuile l="En retard" v="1" s="et 1 à risque" ton="danger" />
        <Tuile l="En cours" v="2" s="2 à lancer" />
        <Tuile l="Travail restant" v="186 h" s="sur tous les postes" />
        <Tuile l="Postes surchargés" v="1" s="cette semaine ou la suivante" ton="warn" />
      </div>
      <div className="border-y border-line px-3 py-2">
        <Onglets libelles={["Planning", "Charge des postes", "Retards · 2"]} />
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[520px]">
          <div className="flex border-b border-line text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">
            <span className="w-40 shrink-0 border-r border-line px-3 py-1.5">Ordre</span>
            <div className="grid flex-1 grid-cols-4">
              {["S42", "S43", "S44", "S45"].map((s) => (
                <span key={s} className="border-r border-line px-2 py-1.5 last:border-0">
                  {s}
                </span>
              ))}
            </div>
          </div>
          {ordres.map((o) => (
            <div key={o.n} className="flex border-b border-line last:border-0">
              <div className="w-40 shrink-0 border-r border-line px-3 py-1.5">
                <p className="flex gap-1 text-[11.5px] font-medium text-ink">
                  <span className="truncate">{o.d}</span>
                  <span className="shrink-0 text-ink-faint">× {o.q}</span>
                </p>
                <p className="truncate text-[9.5px] text-ink-muted">
                  {o.n} · {o.c}
                </p>
              </div>
              <div className="relative h-[38px] flex-1">
                <div
                  className={`absolute top-1/2 h-4 -translate-y-1/2 overflow-hidden rounded ${barre[o.ton]} opacity-30`}
                  style={{ left: `${o.debut}%`, width: `${o.long}%` }}
                />
                <div
                  className={`absolute top-1/2 h-4 -translate-y-1/2 rounded ${barre[o.ton]}`}
                  style={{ left: `${o.debut}%`, width: `${(o.long * o.av) / 100}%` }}
                />
                <span
                  className="absolute top-1/2 size-2 -translate-y-1/2 rotate-45 bg-ink"
                  style={{ left: `${o.promise}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-3 py-2 text-[10px] text-ink-muted">
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-[var(--color-danger)]" />
          En retard
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-[var(--color-warn)]" />
          À risque
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-sky-500" />
          À l&apos;heure
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rotate-45 bg-ink" />
          Livraison promise
        </span>
        <span className="text-ink-faint">Glissez une barre pour déplacer un ordre.</span>
      </div>
    </Chassis>
  );
}

/**
 * Le calcul des besoins, onglet « À fabriquer » : les quatre tuiles, les deux
 * onglets, puis chaque proposition — « Lancer le … · prêt pour le … » et son
 * bouton « Lancer ».
 */
export function EcranBesoins({ className = "" }: { className?: string }) {
  const lignes = [
    { d: "Bride Ø120", q: 40, c: "Atelier du Pont (40)", l: "20 oct.", p: "24 oct.", sous: false, retard: true },
    { d: "Sous-ensemble flasque", q: 80, c: "Garage Central (120)", l: "22 oct.", p: "27 oct.", sous: true, retard: false },
    { d: "Support moteur", q: 120, c: "Garage Central (120)", l: "28 oct.", p: "3 nov.", sous: false, retard: false },
  ];
  return (
    <Chassis titre="Calcul des besoins" className={className}>
      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
        <Tuile l="Lignes à servir" v="5" s="2 déjà couvertes" />
        <Tuile l="À fabriquer" v="3" s="ordres proposés" />
        <Tuile l="À acheter" v="4" s="articles" />
        <Tuile l="Déjà en retard" v="1" s="à lancer aujourd'hui" ton="danger" />
      </div>
      <div className="flex items-center justify-between gap-2 border-y border-line px-3 py-2">
        <Onglets libelles={["À fabriquer (3)", "À acheter (4)"]} />
        <span className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-ink-muted">Tout lancer</span>
      </div>
      <ul>
        {lignes.map((x) => (
          <li key={x.d} className="flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-0">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink">
                {x.sous ? (
                  <span className="rounded bg-surface-2 px-1.5 text-[9px] font-semibold uppercase text-ink-muted">Sous-ensemble</span>
                ) : null}
                {x.d} <span className="text-ink-faint">× {x.q}</span>
              </p>
              <p className="truncate text-[10.5px] text-ink-muted">{x.c}</p>
              <p className="text-[10.5px] text-ink-muted">
                Lancer le{" "}
                <b className={x.retard ? "text-[var(--color-danger)]" : "text-ink"}>{x.l}</b> · prêt pour le{" "}
                <b className="text-ink">{x.p}</b>
              </p>
            </div>
            <span className="shrink-0 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white">Lancer</span>
          </li>
        ))}
      </ul>
    </Chassis>
  );
}

/**
 * Les marchés publics du CRM : les trois tuiles, les quatre onglets, puis une
 * annonce — l'échéance à gauche (« J-12 »), l'objet, l'acheteur et le lieu, les
 * puces, et les boutons de la carte.
 */
export function EcranMarches({ className = "" }: { className?: string }) {
  const annonces = [
    {
      j: "J-5",
      jour: "21 oct.",
      ton: "danger",
      o: "Travaux de menuiserie intérieure — groupe scolaire",
      a: "Commune de Saint-Lô",
      lieu: "Manche",
      puces: ["Menuiserie", "Travaux"],
      nouveau: true,
    },
    {
      j: "J-12",
      jour: "28 oct.",
      ton: "warn",
      o: "Fourniture et pose de fenêtres aluminium",
      a: "Office public de l'habitat",
      lieu: "Calvados",
      puces: ["Menuiserie", "+ 1 autre métier", "Travaux"],
      nouveau: false,
    },
  ] as const;
  const teinte = { danger: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]", warn: "bg-amber-500/15 text-[var(--color-warn)]" } as const;
  return (
    <Chassis titre="Marchés publics" className={className}>
      <div className="grid grid-cols-3 gap-2 p-3">
        <Tuile l="Marchés ouverts" v="14" s="dont 3 nouveaux" />
        <Tuile l="Ferment cette semaine" v="2" ton="warn" />
        <Tuile l="Suivis" v="1" />
      </div>
      <div className="border-y border-line px-3 py-2">
        <Onglets libelles={["Pour vous", "Suivis · 1", "Écartés · 4", "Qui gagne"]} />
      </div>
      <div className="space-y-2.5 bg-canvas p-3">
        {annonces.map((x) => (
          <div key={x.o} className="rounded-xl border border-line bg-surface p-3">
            <div className="flex gap-3">
              <div className={`flex w-14 shrink-0 flex-col items-center justify-center self-start rounded-lg px-1 py-2 text-center ${teinte[x.ton]}`}>
                <span className="text-[13px] font-semibold leading-tight tabular-nums">{x.j}</span>
                <span className="text-[9.5px] opacity-80">{x.jour}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-[12px] font-semibold leading-snug text-ink">{x.o}</p>
                <p className="mt-0.5 truncate text-[10.5px] text-ink-muted">
                  {x.a} · {x.lieu}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {x.nouveau ? (
                    <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-sky-700">Nouveau</span>
                  ) : null}
                  {x.puces.map((p, i) => (
                    <span
                      key={p}
                      className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${
                        i === 0 ? "bg-accent-soft text-accent-strong" : "border border-line text-ink-muted"
                      }`}
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-2 text-[10.5px] font-medium">
              <span className="rounded-lg bg-accent px-2 py-1 text-white">Suivre</span>
              <span className="rounded-lg px-2 py-1 text-ink-muted">Résumer · 2 crédits</span>
              <span className="rounded-lg px-2 py-1 text-ink-muted">Écarter</span>
              <span className="ml-auto text-accent">Ouvrir le dossier →</span>
            </div>
          </div>
        ))}
      </div>
    </Chassis>
  );
}

/**
 * Le bloc « Registre des entreprises » d'une fiche, après « Compléter » : les
 * tuiles lues au registre, puis la phrase qui dit ce qui sera écrit.
 */
export function EcranRegistre({ className = "" }: { className?: string }) {
  return (
    <Chassis titre="Piste — Menuiserie Lefort" className={className}>
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-sky-400 to-indigo-600 text-[13px] text-white">
          ⌂
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink">Registre des entreprises</p>
          <p className="text-[11px] text-ink-muted">Activité, effectif, dirigeant, adresse.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3">
        {[
          ["Activité", "Travaux de menuiserie bois", "43.32A"],
          ["Effectif", "10 à 19 salariés", "relevé en 2024"],
          ["Chiffre d'affaires", "1,4 M€", "2024"],
          ["Création", "12 mars 2009", ""],
        ].map(([l, v, d]) => (
          <div key={l} className="min-w-0 rounded-lg border border-line bg-canvas p-2.5">
            <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">{l}</p>
            <p className="mt-0.5 truncate text-[12px] font-medium text-ink">{v}</p>
            {d ? <p className="text-[10px] text-ink-faint">{d}</p> : null}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5">
        <p className="text-[11px] text-ink-muted">À ajouter : l&apos;effectif, le chiffre d&apos;affaires, l&apos;adresse et une note.</p>
        <span className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white">Ajouter à la fiche</span>
      </div>
    </Chassis>
  );
}

/**
 * Les congés des RH : les quatre onglets du registre (`config/rh.ts`), ses six
 * colonnes, et les états traduits par `lib/erp/lexique.ts`.
 */
export function EcranConges({ className = "" }: { className?: string }) {
  const lignes = [
    { n: "Claire Martin", t: "Congés payés", du: "27/10/2026", au: "31/10/2026", e: "Approuvée", j: "5" },
    { n: "Karim Benali", t: "Récupération", du: "03/11/2026", au: "03/11/2026", e: "Approuvée", j: "1" },
    { n: "Thomas Roux", t: "Congés payés", du: "22/12/2026", au: "02/01/2027", e: "Refusée", j: "8" },
  ];
  return (
    <Chassis titre="Congés" className={className}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <Onglets libelles={["Toutes", "À statuer", "Approuvées", "Refusées"]} />
        <span className="hidden shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-medium text-white sm:inline-flex">
          <Plus className="size-3" />
          Nouvelle demande de congé
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[10px] uppercase tracking-wider text-ink-faint">
              <th className="px-4 py-2 font-semibold">Salarié</th>
              <th className="hidden px-4 py-2 font-semibold sm:table-cell">Type</th>
              <th className="px-4 py-2 font-semibold">Du</th>
              <th className="hidden px-4 py-2 font-semibold md:table-cell">Au</th>
              <th className="px-4 py-2 font-semibold">État</th>
              <th className="px-4 py-2 text-right font-semibold">Jours</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.n} className="border-b border-line last:border-0">
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] font-medium text-ink">{l.n}</td>
                <td className="hidden whitespace-nowrap px-4 py-2.5 text-[12px] text-ink-muted sm:table-cell">{l.t}</td>
                <td className="whitespace-nowrap px-4 py-2.5 text-[12px] text-ink-muted">{l.du}</td>
                <td className="hidden whitespace-nowrap px-4 py-2.5 text-[12px] text-ink-muted md:table-cell">{l.au}</td>
                <td className="px-4 py-2.5">
                  <Etat libelle={l.e} ton={l.e === "Approuvée" ? "ok" : "attente"} />
                </td>
                <td className="px-4 py-2.5 text-right text-[12px] font-semibold tabular-nums text-ink">{l.j}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Chassis>
  );
}

/**
 * La boîte de réception rangée : les quatre onglets du tri (`lib/mail/tri-regles.ts`),
 * le bouton « Actualiser », puis les messages de l'onglet « Principale ».
 */
export function EcranTri({ className = "" }: { className?: string }) {
  const messages = [
    { de: "Atelier du Pont", h: "09:41", o: "Re : Devis SAL-QTN-2026-00014", doc: true },
    { de: "Menuiserie Lefort", h: "08:12", o: "Plans pour la commande de novembre", doc: false },
    { de: "Garage Central", h: "hier", o: "Facture réglée ce matin", doc: true },
  ];
  return (
    <Chassis titre="Messagerie — contact@" className={className}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <Onglets libelles={["Principale", "Notifications", "Promotions", "Réseaux"]} />
        <span className="shrink-0 rounded-lg border border-line px-2 py-1 text-[10.5px] font-medium text-ink-muted">Actualiser</span>
      </div>
      <ul>
        {messages.map((m, i) => (
          <li key={m.o} className={`border-b border-line px-4 py-2.5 last:border-0 ${i === 0 ? "bg-accent-soft/60" : ""}`}>
            <div className="flex items-baseline gap-2">
              <span className={`min-w-0 flex-1 truncate text-[12px] text-ink ${i === 0 ? "font-medium" : ""}`}>{m.de}</span>
              <span className="shrink-0 text-[10px] tabular-nums text-ink-faint">{m.h}</span>
            </div>
            <p className="truncate text-[11px] text-ink-muted">{m.o}</p>
            {m.doc ? <p className="mt-0.5 text-[10px] text-[var(--color-accent-strong)]">rattaché</p> : null}
          </li>
        ))}
      </ul>
    </Chassis>
  );
}
