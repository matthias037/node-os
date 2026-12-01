import type { CSSProperties, ReactNode } from "react";
import { Check, Delete, LogIn, Mail, X } from "lucide-react";

/**
 * Les écrans des trois parcours de « Le système » (23/10/2026).
 *
 * ── Pourquoi ils changent à chaque étape ────────────────────────────────────
 *
 * Demande de Matthias : « les pages ne sont pas de vraies interfaces ». Le
 * parcours affichait un écran FIGÉ pendant que ses étapes défilaient. Chaque
 * étape a désormais SON écran, dans l'état où le logiciel est à ce moment-là, et
 * le geste s'y joue : le code se tape, la facture passe « En retard », le bouton
 * « Convertir en facture » s'enfonce, l'exécution passe de « En cours » à
 * « Réussie ».
 *
 * ── La règle de fidélité (brief § 3) ────────────────────────────────────────
 *
 * Chaque libellé vient du logiciel, et nulle part ailleurs :
 *   • factures de vente : onglets et colonnes de `config/erp.ts`
 *     (`factures-vente`, `ongletsFacture`), états de `lib/erp/etats.ts` ;
 *   • devis : écran de saisie (« Total HT » seul) et fiche (trois totaux,
 *     « Convertir en facture », « Envoyer le devis par e-mail ») — brief § 3 ;
 *   • envoi : `components/erp/envoi-email.tsx` et `envoiEmail` de la ressource
 *     (objet « Votre facture {numero} », message, « Le PDF de … sera joint
 *     automatiquement. ») ;
 *   • export FEC : `components/erp/export-fec.tsx`, colonnes de `lib/erp/fec.ts` ;
 *   • borne : `app/pointage/page.tsx` (« Votre code », points masqués, pavé,
 *     « Arrivée enregistrée à ») ;
 *   • présences et feuilles de temps : `config/rh.ts`, `config/gantt.ts` ; la
 *     borne laisse la feuille en brouillon (`lib/pointage/production.ts`) ;
 *   • automatisation : l'extrait déjà relu, et « En cours » / « Réussie » de
 *     `app/autopilot/taches/page.tsx` ;
 *   • l'alerte : objet et lignes de `lib/autopilot/actions/factures-en-retard.ts`.
 *
 * ── Le mouvement ────────────────────────────────────────────────────────────
 *
 * Tout passe par des classes `ep-*` (globals.css) et un délai `--d`. Sans
 * animation (`prefers-reduced-motion`), chaque écran s'affiche directement dans
 * son état final. Le contenu est une IMAGE : `role="img"` et un libellé, le
 * détail `aria-hidden`.
 */

export type IdParcours = "devis" | "borne" | "relance";

const d = (secondes: number) => ({ "--d": `${secondes}s` }) as CSSProperties;

export function Fenetre({ titre, libelle, children }: { titre: ReactNode; libelle: string; children: ReactNode }) {
  return (
    <div
      role="img"
      aria-label={libelle}
      className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-ecran)]"
    >
      <div aria-hidden>
        <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5">
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="ml-2 min-w-0 truncate text-[11px] font-medium text-ink-faint">{titre}</span>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Deux états au même endroit : le premier s'efface, le second paraît, à `--d`. */
function Bascule({ avant, apres, delai, className = "" }: { avant: ReactNode; apres: ReactNode; delai: number; className?: string }) {
  return (
    <span className={`inline-grid ${className}`}>
      <span className="ep-avant [grid-area:1/1]" style={d(delai)}>
        {avant}
      </span>
      <span className="ep-apres [grid-area:1/1]" style={d(delai)}>
        {apres}
      </span>
    </span>
  );
}

export type Ton = "ok" | "warn" | "danger" | "neutre";
const TONS: Record<Ton, string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-red-200 bg-red-50 text-red-700",
  neutre: "border-line bg-surface-2 text-ink-muted",
};
export function Etat({ ton, children }: { ton: Ton; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONS[ton]}`}>
      {children}
    </span>
  );
}

export function Onglets({ liste, actif }: { liste: string[]; actif: string }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-line px-4 py-2.5">
      {liste.map((o) => (
        <span
          key={o}
          className={`rounded-md px-2 py-1 text-[11px] font-medium ${o === actif ? "bg-surface-2 text-ink" : "text-ink-faint"}`}
        >
          {o}
        </span>
      ))}
    </div>
  );
}

/** Un tableau du logiciel : en-têtes en capitales (comme dans le produit), lignes au choix. */
export function Tableau({
  colonnes,
  droite = [],
  lignes,
}: {
  colonnes: string[];
  droite?: number[];
  lignes: Array<{ cellules: ReactNode[]; vive?: boolean; delai?: number }>;
}) {
  return (
    <table className="w-full border-collapse text-left">
      <thead>
        <tr className="border-b border-line text-[9.5px] uppercase tracking-wider text-ink-faint">
          {colonnes.map((c, i) => (
            <th key={c} className={`whitespace-nowrap px-3 py-2 font-semibold ${droite.includes(i) ? "text-right" : ""}`}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lignes.map((l, k) => (
          <tr
            key={k}
            className={`border-b border-line last:border-0 ${l.vive ? "ep-entre bg-[color-mix(in_oklab,var(--color-accent)_6%,transparent)]" : ""}`}
            style={l.vive ? d(l.delai ?? 0.3) : undefined}
          >
            {l.cellules.map((c, i) => (
              <td
                key={i}
                className={`whitespace-nowrap px-3 py-2.5 text-[11.5px] tabular-nums ${i === 0 ? "text-ink" : "text-ink-muted"} ${droite.includes(i) ? "text-right" : ""}`}
              >
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Le chemin d'un devis
// ═══════════════════════════════════════════════════════════════════════════

const LIGNES_DEVIS = [
  { a: "Prestation — étude", q: "7", p: "150,00 €", r: "0 %" },
  { a: "Prestation — pose", q: "9", p: "95,00 €", r: "6 %" },
];

function LignesDevis({ vivantes }: { vivantes: boolean }) {
  return (
    <Tableau
      colonnes={["Article", "Qté", "Prix unit.", "Remise %"]}
      droite={[1, 2, 3]}
      lignes={LIGNES_DEVIS.map((l, i) => ({
        cellules: [l.a, l.q, l.p, l.r],
        vive: vivantes,
        delai: 0.7 + i * 0.35,
      }))}
    />
  );
}

function Totaux({ complets }: { complets: boolean }) {
  return (
    <dl className="ml-auto w-56 space-y-1 px-4 py-3 text-[11.5px]">
      <div className="flex justify-between">
        <dt className="text-ink-muted">Total HT</dt>
        <dd className="tabular-nums text-ink">1 852,50 €</dd>
      </div>
      {complets ? (
        <>
          <div className="flex justify-between">
            <dt className="text-ink-muted">TVA 20 %</dt>
            <dd className="tabular-nums text-ink">370,50 €</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-1">
            <dt className="font-semibold text-ink">Total TTC</dt>
            <dd className="font-semibold tabular-nums text-ink">2 223,00 €</dd>
          </div>
        </>
      ) : null}
    </dl>
  );
}

function Repris({ children, delai = 0.3 }: { children: ReactNode; delai?: number }) {
  return (
    <span
      className="ep-entre rounded-md bg-[color-mix(in_oklab,var(--color-accent)_9%,transparent)] px-1.5 py-0.5 font-medium text-ink ring-1 ring-[color-mix(in_oklab,var(--color-accent)_35%,transparent)]"
      style={d(delai)}
    >
      {children}
    </span>
  );
}

function EtapeDevis({ etape }: { etape: number }) {
  switch (etape) {
    case 0:
      return (
        <Fenetre titre="Affaires — Tableau" libelle="Le tableau des affaires du CRM, avec l'affaire Atelier du Pont en proposition.">
          <Onglets liste={["Liste", "Tableau"]} actif="Tableau" />
          <div className="grid grid-cols-3 gap-2.5 p-3">
            {[
              { l: "Qualification", n: 2, cartes: [{ e: "Menuiserie Lefort", s: "Rappeler après le salon", m: "6 400 €", dt: "30/09/2026" }, { e: "Garage Central", s: "Visite de l'atelier", m: "2 900 €", dt: "15/10/2026" }] },
              { l: "Proposition", n: 1, cartes: [{ e: "Atelier du Pont", s: "Devis envoyé, relancer jeudi", m: "1 852,50 €", dt: "24/09/2026", vive: true }] },
              { l: "Négociation", n: 1, cartes: [{ e: "Cabinet Vasseur", s: "Remise à discuter", m: "8 940 €", dt: "18/09/2026" }] },
            ].map((c) => (
              <div key={c.l} className="min-w-0 rounded-xl bg-canvas p-2">
                <p className="flex items-center justify-between px-1 text-[10.5px] font-semibold text-ink-muted">
                  {c.l}
                  <span className="rounded-full bg-surface px-1.5 text-[10px] text-ink-faint">{c.n}</span>
                </p>
                <div className="mt-2 space-y-2">
                  {c.cartes.map((k) => (
                    <div
                      key={k.e}
                      className={`rounded-lg border bg-surface p-2 ${"vive" in k ? "ep-entre border-[var(--color-accent)] shadow-[var(--shadow-carte-hover)]" : "border-line"}`}
                      style={"vive" in k ? d(0.4) : undefined}
                    >
                      <p className="truncate text-[11.5px] font-medium text-ink">{k.e}</p>
                      <p className="truncate text-[10.5px] text-ink-muted">{k.s}</p>
                      <div className="mt-1.5 flex justify-between text-[10.5px] tabular-nums">
                        <span className="text-ink">{k.m}</span>
                        <span className="text-ink-faint">{k.dt}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Fenetre>
      );
    case 1:
      return (
        <Fenetre titre="Nouveau devis" libelle="La saisie d'un devis : le client Atelier du Pont est repris, les lignes se remplissent.">
          <div className="grid grid-cols-2 gap-3 px-4 pt-4">
            <div>
              <p className="text-[10.5px] font-medium text-ink-muted">Client</p>
              <p className="mt-1 rounded-lg border border-line px-2.5 py-1.5 text-[12px]">
                <Repris delai={0.25}>Atelier du Pont</Repris>
              </p>
            </div>
            <div>
              <p className="text-[10.5px] font-medium text-ink-muted">Valable jusqu&apos;au</p>
              <p className="mt-1 rounded-lg border border-line px-2.5 py-1.5 text-[12px] tabular-nums text-ink">01/10/2026</p>
            </div>
          </div>
          <p className="px-4 pt-4 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">Lignes du devis</p>
          <LignesDevis vivantes />
          <div className="ep-entre" style={d(1.5)}>
            <Totaux complets={false} />
          </div>
        </Fenetre>
      );
    case 2:
      return (
        <div className="grid">
          <div className="ep-avant [grid-area:1/1]" style={d(2.1)}>
            <Fenetre titre="SAL-QTN-2026-00014 — Atelier du Pont" libelle="Le devis accepté, converti en facture d'un clic.">
              <div className="flex items-center justify-between px-4 pt-3.5">
                <p className="text-[12.5px] font-medium text-ink">Atelier du Pont</p>
                <Bascule delai={0.6} avant={<Etat ton="warn">Envoyé</Etat>} apres={<Etat ton="ok">Accepté</Etat>} />
              </div>
              <LignesDevis vivantes={false} />
              <Totaux complets />
              <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
                <span
                  className="ep-appui inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-[11px] font-medium text-white"
                  style={d(1.4)}
                >
                  <Check className="size-3" />
                  Convertir en facture
                </span>
                <span className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-ink-muted">
                  Envoyer le devis par e-mail
                </span>
              </div>
            </Fenetre>
          </div>
          <div className="ep-apres [grid-area:1/1]" style={d(2.1)}>
            <Fenetre titre="ACC-SINV-2026-00014 — Atelier du Pont" libelle="La facture née du devis, avec les mêmes lignes.">
              <div className="flex items-center justify-between px-4 pt-3.5">
                <p className="text-[12.5px] font-medium text-ink">Atelier du Pont</p>
                <Etat ton="neutre">Brouillon</Etat>
              </div>
              <LignesDevis vivantes={false} />
              <Totaux complets />
            </Fenetre>
          </div>
        </div>
      );
    case 3:
      return (
        <Fenetre titre="ACC-SINV-2026-00014 — Atelier du Pont" libelle="L'envoi de la facture par e-mail, depuis la boîte de l'entreprise, PDF joint.">
          <div className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[13px] font-semibold text-ink">Envoyer la facture par e-mail</p>
                <p className="mt-0.5 text-[11.5px] text-ink-muted">
                  Le PDF de ACC-SINV-2026-00014 sera joint automatiquement.
                </p>
              </div>
              <X className="size-4 shrink-0 text-ink-faint" />
            </div>
            <div className="mt-3 space-y-2.5 text-[11.5px]">
              {[
                { l: "Expéditeur", v: "Contact — contact@exemple.fr" },
                { l: "Destinataires", v: "c.martin@atelierdupont.fr" },
                { l: "Objet", v: "Votre facture ACC-SINV-2026-00014" },
              ].map((c, i) => (
                <div key={c.l} className="ep-entre" style={d(0.2 + i * 0.2)}>
                  <p className="text-[10.5px] font-medium text-ink-muted">{c.l}</p>
                  <p className="mt-1 truncate rounded-lg border border-line px-2.5 py-1.5 text-ink">{c.v}</p>
                </div>
              ))}
              <div className="ep-entre" style={d(0.8)}>
                <p className="text-[10.5px] font-medium text-ink-muted">Message</p>
                <p className="mt-1 whitespace-pre-line rounded-lg border border-line px-2.5 py-1.5 leading-relaxed text-ink">
                  {"Bonjour,\n\nVous trouverez ci-joint la facture ACC-SINV-2026-00014.\n\nBien cordialement,"}
                </p>
              </div>
            </div>
            <div className="mt-3.5 flex justify-end gap-2">
              <span className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-ink-muted">Annuler</span>
              <span
                className="ep-appui inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-[11px] font-medium text-white"
                style={d(1.8)}
              >
                <Mail className="size-3" />
                <Bascule delai={2} avant="Envoyer" apres="Envoi…" />
              </span>
            </div>
          </div>
        </Fenetre>
      );
    default:
      return (
        <Fenetre titre="Export FEC" libelle="L'export FEC : la facture reprise dans le fichier des écritures comptables.">
          <div className="p-4">
            <p className="text-[14px] font-semibold text-ink">Export FEC</p>
            <p className="mt-0.5 text-[11.5px] text-ink-muted">
              Le fichier des écritures comptables à remettre à l&apos;administration en cas de contrôle.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-[11.5px]">
              {[
                { l: "Début de l'exercice", v: "01/01/2026" },
                { l: "Fin de l'exercice", v: "31/12/2026" },
              ].map((c) => (
                <div key={c.l}>
                  <p className="text-[10.5px] font-medium text-ink-muted">{c.l}</p>
                  <p className="mt-1 rounded-lg border border-line px-2.5 py-1.5 tabular-nums text-ink">{c.v}</p>
                </div>
              ))}
            </div>
            <span
              className="ep-appui mt-3 inline-flex rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-[11px] font-medium text-white"
              style={d(0.7)}
            >
              <Bascule
                delai={0.8}
                avant="Télécharger le FEC"
                apres={<Bascule delai={1.6} avant="Constitution du fichier…" apres="Télécharger le FEC" />}
              />
            </span>
            <div className="ep-entre mt-4 overflow-hidden rounded-lg border border-line" style={d(1.6)}>
              <p className="border-b border-line bg-surface-2 px-3 py-1.5 text-[10px] text-ink-faint">
                Extrait du fichier — une ligne de la facture
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse font-mono text-[10px]">
                  <thead>
                    <tr className="text-ink-faint">
                      {["JournalCode", "EcritureNum", "CompteNum", "CompAuxLib", "PieceRef", "Debit"].map((c) => (
                        <th key={c} className="px-3 py-1.5 text-left font-normal">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="text-ink">
                      {["VE", "142", "411", "Atelier du Pont", "ACC-SINV-2026-00014", "2223,00"].map((c, i) => (
                        <td key={i} className="whitespace-nowrap px-3 py-1.5">{c}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </Fenetre>
      );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Une heure pointée
// ═══════════════════════════════════════════════════════════════════════════

function EtapeBorne({ etape }: { etape: number }) {
  if (etape === 0) {
    return (
      <Fenetre titre="Borne — entrée de l'atelier" libelle="La borne de pointage : un code tapé, l'arrivée enregistrée.">
        <div className="grid min-h-[300px] px-6 py-5">
          <div className="ep-avant [grid-area:1/1]" style={d(2)}>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-ink">
              <LogIn className="size-3.5" /> Présence
            </span>
            <p className="mt-4 text-center text-[13px] text-ink-muted">Votre code</p>
            <div className="mt-3 flex justify-center gap-2.5">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="ep-point size-3 rounded-full bg-[var(--color-surface-hover)]" style={d(0.4 + i * 0.3)} />
              ))}
            </div>
            <div className="mx-auto mt-4 grid max-w-[200px] grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((t, i) =>
                t === "" ? (
                  <span key={i} />
                ) : (
                  <span
                    key={i}
                    className={`grid h-9 place-items-center rounded-xl text-[15px] font-semibold ${
                      t === "⌫" ? "text-ink-faint" : "border border-line bg-surface-2 text-ink"
                    }`}
                  >
                    {t === "⌫" ? <Delete className="size-4" /> : t}
                  </span>
                ),
              )}
            </div>
          </div>
          <div className="ep-apres [grid-area:1/1] self-center" style={d(2)}>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-6 text-center">
              <Check className="mx-auto mb-2 size-9 text-emerald-600" />
              <p className="text-[20px] font-bold text-ink">Thomas Roux</p>
              <p className="mt-1 text-[14px] text-emerald-700">Arrivée enregistrée à 07:58</p>
            </div>
          </div>
        </div>
      </Fenetre>
    );
  }
  if (etape === 1) {
    return (
      <Fenetre titre="Présences" libelle="Les présences des ressources humaines : celle de Thomas Roux est arrivée dans la nuit.">
        <Onglets liste={["Toutes", "Présents", "Absents", "En congé"]} actif="Toutes" />
        <Tableau
          colonnes={["Salarié", "Date", "Statut", "Heures"]}
          droite={[3]}
          lignes={[
            { cellules: ["Thomas Roux", "15/09/2026", "Présent", "7,5"], vive: true, delai: 0.5 },
            { cellules: ["Claire Martin", "14/09/2026", "Présent", "8"] },
            { cellules: ["Thomas Roux", "14/09/2026", "Présent", "7,5"] },
            { cellules: ["Claire Martin", "11/09/2026", "Présent", "7"] },
          ]}
        />
      </Fenetre>
    );
  }
  return (
    <Fenetre titre="Feuilles de temps" libelle="Les feuilles de temps du projet : le temps de production pointé à la borne y est arrivé.">
      <Onglets liste={["Toutes", "Brouillons", "Validées"]} actif="Toutes" />
      <Tableau
        colonnes={["N°", "Salarié", "Du", "Au", "État", "Heures"]}
        droite={[5]}
        lignes={[
          { cellules: ["TS-2026-00042", "Thomas Roux", "15/09/2026", "15/09/2026", "Brouillon", "2,1"], vive: true, delai: 0.5 },
          { cellules: ["TS-2026-00041", "Thomas Roux", "14/09/2026", "14/09/2026", "Brouillon", "3,4"] },
          { cellules: ["TS-2026-00040", "Claire Martin", "08/09/2026", "12/09/2026", "Validée", "12"] },
        ]}
      />
    </Fenetre>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Une facture en retard
// ═══════════════════════════════════════════════════════════════════════════

function EtapeRelance({ etape }: { etape: number }) {
  if (etape === 0) {
    const passe = (delai: number) => (
      <Bascule delai={delai} avant={<Etat ton="warn">À encaisser</Etat>} apres={<Etat ton="danger">En retard</Etat>} />
    );
    return (
      <Fenetre titre="Factures de vente" libelle="Les factures de vente : deux factures passent en retard.">
        <Onglets liste={["Toutes", "Brouillons", "À encaisser", "En retard", "Payées", "Avoirs", "Annulées"]} actif="Toutes" />
        <Tableau
          colonnes={["N°", "Client", "Date", "Échéance", "État", "Montant"]}
          droite={[5]}
          lignes={[
            { cellules: ["ACC-SINV-2026-00014", "Atelier du Pont", "10/09/2026", "10/10/2026", <Etat key="e" ton="warn">À encaisser</Etat>, "2 223,00 €"] },
            { cellules: ["ACC-SINV-2026-00011", "Garage Central", "13/07/2026", "12/08/2026", passe(1.3), "1 260,00 €"] },
            { cellules: ["ACC-SINV-2026-00009", "Cabinet Vasseur", "07/07/2026", "06/08/2026", passe(0.8), "1 890,00 €"] },
            { cellules: ["ACC-SINV-2026-00008", "Boulangerie Moreau", "01/07/2026", "31/07/2026", <Etat key="e" ton="ok">Payée</Etat>, "980,00 €"] },
          ]}
        />
      </Fenetre>
    );
  }
  if (etape === 1) {
    return (
      <Fenetre titre="Automatisations" libelle="L'automatisation du lundi s'exécute et signale deux factures en retard.">
        <div className="p-4">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                  Alerter sur les factures en retard
                </span>
                <p className="mt-1.5 text-[13px] font-semibold text-ink">Relance du lundi</p>
              </div>
              <Etat ton="ok">Actif</Etat>
            </div>
            <dl className="mt-3 space-y-1 rounded-lg border border-line bg-canvas p-3 text-[11px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Fréquence</dt>
                <dd className="font-medium text-ink">Tous les lundis à 08:00</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Prochaine exécution</dt>
                <dd className="font-medium text-amber-700">
                  <Bascule delai={1.6} avant="14 sept. 2026, 08:00" apres="21 sept. 2026, 08:00" />
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Programmée par</dt>
                <dd className="text-ink">Claire Martin</dd>
              </div>
            </dl>
            <div className="mt-3 text-[11px]">
              <div className="flex items-center gap-2">
                <Bascule delai={1.4} avant={<Etat ton="warn">En cours</Etat>} apres={<Etat ton="ok">Réussie</Etat>} />
                <span className="text-ink-muted">14 sept. 2026, 08:00</span>
              </div>
              <p className="ep-entre mt-1 text-ink-muted" style={d(1.5)}>
                2 factures en retard (3 150,00 €) signalées
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[10px] text-ink-faint">
              <span>1 crédit par exécution · plafond 50/jour</span>
              <span className="font-medium text-ink-muted">Historique</span>
            </div>
          </div>
        </div>
      </Fenetre>
    );
  }
  return (
    <Fenetre titre="Messagerie — Messages envoyés" libelle="Le message d'alerte, envoyé depuis la boîte de l'entreprise.">
      <div className="grid grid-cols-[148px_1fr]">
        <div className="border-r border-line bg-canvas p-2">
          {["Boîte de réception", "Messages suivis", "Messages envoyés", "Corbeille", "Indésirables"].map((r) => (
            <p
              key={r}
              className={`truncate rounded-md px-2 py-1.5 text-[10.5px] ${r === "Messages envoyés" ? "bg-surface font-medium text-ink" : "text-ink-faint"}`}
            >
              {r}
            </p>
          ))}
        </div>
        <div className="ep-entre min-w-0 p-4" style={d(0.3)}>
          <p className="text-[13px] font-semibold text-ink">2 factures en retard — 3 150,00 € à recouvrer</p>
          <p className="mt-2 text-[11px] text-ink">Contact &lt;contact@exemple.fr&gt;</p>
          <p className="text-[10.5px] text-ink-muted">À : direction@exemple.fr</p>
          <p className="text-[10.5px] text-ink-faint">lundi 14 septembre à 08:00</p>
          <div className="mt-3 space-y-0.5 border-t border-line pt-3 text-[11px] leading-relaxed text-ink">
            <p>2 facture(s) de vente en retard de plus de 30 jours.</p>
            <p>Total restant dû : 3 150,00 €</p>
            <p className="pt-2 text-ink-muted">- Cabinet Vasseur · ACC-SINV-2026-00009 · échue le 2026-08-06 (39 j) · 1 890,00 €</p>
            <p className="text-ink-muted">- Garage Central · ACC-SINV-2026-00011 · échue le 2026-08-12 (33 j) · 1 260,00 €</p>
          </div>
          <div className="mt-3 flex gap-1.5">
            {["Répondre", "Répondre à tous", "Transférer"].map((b) => (
              <span key={b} className="rounded-md border border-line px-2 py-1 text-[10px] text-ink-muted">
                {b}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Fenetre>
  );
}

/** L'écran d'un parcours à l'étape voulue, remonté à chaque étape (la clé change). */
export function EcranParcours({ parcours, etape }: { parcours: IdParcours; etape: number }) {
  return (
    <div key={`${parcours}-${etape}`}>
      {parcours === "devis" ? (
        <EtapeDevis etape={etape} />
      ) : parcours === "borne" ? (
        <EtapeBorne etape={etape} />
      ) : (
        <EtapeRelance etape={etape} />
      )}
    </div>
  );
}
