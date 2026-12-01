"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Apple, ArrowUpRight, CalendarClock, Check, ChevronDown, Clock, FolderOpen, FolderSearch, Lock, Users, X, type LucideIcon } from "lucide-react";

import { BlocAgenda } from "@/components/ia/connecteurs-agenda";
import { BlocCanaux, CeQueRecoitVotreOutil, TuileGenre } from "@/components/ia/connecteurs-canaux";
import { BlocDossiers } from "@/components/ia/connecteurs-dossiers";
import { Pastille } from "@/components/ia/connecteurs-kit";
import { GoogleIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import { BlocRangement } from "@/components/ia/connecteurs-rangement";
import { BlocRendezVous } from "@/components/ia/connecteurs-rendezvous";
import { BlocContacts } from "@/components/ia/contacts-import";
import { DEJA_RELIES, EXEMPLE_WEBHOOK, pasEncorePour, type DefinitionEvenement } from "@/config/connecteurs";
import { planAllows, type PlanId } from "@/config/plans";
import type { EtatAgenda } from "@/lib/agenda/etat";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import type { EtatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { FOURNISSEURS, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import type { Canal } from "@/lib/connecteurs/depot";
import { LOGICIELS, logicielInitial, tuilesLogiciels, type LogicielId } from "@/lib/connecteurs/logiciels";
import { dossiersSansLesComptesDelies, sansLesComptesDelies, type CleDeBranchement } from "@/lib/connecteurs/vue-densemble";
import type { EtatWhatsApp } from "@/lib/connecteurs/whatsapp/service";
import type { EtatDesContacts } from "@/lib/contacts/etat";
import type { EtatDesDossiers } from "@/lib/dossiers/etat";
import type { EtatDuRangement } from "@/lib/rangement/etat";

/**
 * L'écran des connecteurs.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA RÈGLE DE CET ÉCRAN : RIEN N'Y EST AFFICHÉ QUI NE FONCTIONNE PAS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'écran d'origine montrait sept cartes. Trois menaient à un message d'erreur
 * (« Connecter avec Google »), deux passaient à « Branché » sans que rien ne
 * parte jamais (Slack, Dropbox), deux disaient « À construire ». Aucune n'avait
 * été reliée, par aucun client.
 *
 * Trois règles en découlent, et il ne faut pas les défaire :
 *
 *   • un canal n'apparaît dans la liste que s'il a REÇU un message — la
 *     création envoie un essai, et n'enregistre rien s'il est refusé ;
 *   • chaque canal porte sa dernière réponse, datée, dans les mots du service ;
 *   • ce qui n'existe pas est écrit sous « Pas encore », avec la raison, et
 *     SANS BOUTON. Un bouton qui mène à un refus est pire qu'une absence.
 *
 * ── Sa forme, depuis le 23/10/2026 : une tuile par LOGICIEL ─────────────────
 *
 * « Au lieu de dire pour quoi connecter, mets directement les logiciels à
 * connecter, modernise un peu l'interface et rends-la beaucoup plus simple »
 * (Matthias, 23/10/2026). L'écran s'ouvre sur Google, Outlook, Apple, Teams,
 * Slack… ; toucher l'un ouvre UN panneau avec tout ce que NØDE OS fait avec
 * lui (`lib/connecteurs/logiciels.ts`). Les blocs de chaque fonction sont ceux
 * d'avant, avec leurs preuves.
 *
 * ── Avant, depuis le 07/10/2026 : des tuiles par fonction, puis UN panneau ───
 *
 * La version précédente tenait ces règles, mais c'était une longue colonne de
 * blocs de texte : « refais une meilleure interface, plus jolie et surtout
 * beaucoup plus simple à comprendre et utiliser » (Matthias). L'écran s'ouvre
 * donc sur une tuile par branchement — sa couleur, son nom, et son ÉTAT en un
 * mot — et ne montre qu'un panneau à la fois, celui de la tuile touchée.
 *
 * ⚠️  Les tuiles ne sont pas le retour des sept cartes : il n'y en a que pour ce
 *     qui fonctionne, et leur mot d'état est calculé à partir de la même preuve
 *     que les panneaux (`lib/connecteurs/vue-densemble.ts`). Une tuile n'est
 *     verte que si quelque chose a été CONSTATÉ.
 *
 * ⚠️  Les panneaux restent montés quand on en change : on ne perd pas une
 *     adresse à moitié collée parce qu'on est allé regarder son agenda.
 *
 * ── Qui voit quoi ───────────────────────────────────────────────────────────
 *
 * L'agenda, les rendez-vous, les contacts et les dossiers ouverts à
 * l'assistant sont à chacun : toute personne règle les siens. Les canaux et le rangement des documents sont à
 * l'entreprise : seul le Dirigeant les voit et les règle. Ce composant n'en est que l'affichage — les routes
 * refont le contrôle (`requireManager`).
 */

/** Le logo d'un logiciel, sur sa pastille. */
function LogoLogiciel({ id, taille = "size-11" }: { id: LogicielId; taille?: string }) {
  const genre = LOGICIELS[id].genre;
  if (genre) return <TuileGenre genre={genre} taille={taille} />;
  const Marque: Record<"google" | "microsoft" | "apple", React.ReactNode> = {
    google: <GoogleIcon className="size-6" />,
    microsoft: <OutlookIcon className="size-6" />,
    apple: <Apple className="size-5 text-white" />,
  };
  const fond = id === "apple" ? "bg-gradient-to-br from-neutral-700 to-neutral-950" : "border border-line bg-white";
  return (
    <span aria-hidden="true" className={`grid ${taille} shrink-0 place-items-center rounded-2xl ${fond}`}>
      {Marque[id as "google" | "microsoft" | "apple"]}
    </span>
  );
}

/** Le titre d'une fonction dans le panneau d'un logiciel : une icône, deux mots. */
const FONCTIONS: Record<CleDeBranchement, { titre: string; icone: LucideIcon }> = {
  agenda: { titre: "Agenda", icone: CalendarClock },
  rendezvous: { titre: "Rendez-vous du jour", icone: CalendarClock },
  contacts: { titre: "Contacts", icone: Users },
  dossiers: { titre: "Dossiers lus par l'assistant", icone: FolderSearch },
  documents: { titre: "Devis et factures rangés", icone: FolderOpen },
  salons: { titre: "Messages à l'équipe", icone: Users },
  automatisations: { titre: "Automatisations", icone: Users },
};

const mouvementReduit = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Connecteurs({
  agenda: agendaInitial,
  comptes: comptesInitiaux,
  retours = {},
  canaux: initiaux,
  estDirigeant,
  evenements,
  plan,
  courrierMicrosoft = false,
  receptionMicrosoft = false,
  contacts,
  rangement: rangementInitial,
  rendezvous: rendezVousInitiaux,
  dossiers: dossiersInitiaux,
  whatsapp,
  whatsappOuvert = false,
  pour,
  panneau,
  temoinDesDossiers,
}: {
  agenda: EtatAgenda;
  /** Les comptes que la personne peut relier (Microsoft 365, Google) — fermés tant que l'espace n'y a pas accès. */
  comptes: EtatsDesComptes;
  /** L'issue d'un parcours chez un fournisseur, lue dans l'adresse au retour. */
  retours?: Partial<Record<FournisseurDeCompte, string>>;
  canaux: Canal[];
  estDirigeant: boolean;
  /** Les événements que le forfait de l'entreprise permet de suivre. */
  evenements: readonly DefinitionEvenement[];
  plan: PlanId;
  /** L'envoi d'e-mails par Microsoft 365 est-il ouvert à l'espace ? Il se règle dans « Boîtes mail », pas ici. */
  courrierMicrosoft?: boolean;
  /** Et la réception de ses messages ? Même écran, son propre réglage. */
  receptionMicrosoft?: boolean;
  /** L'import des contacts : chez qui la personne peut relire son carnet, et ce qui attend sa relecture. */
  contacts?: EtatDesContacts;
  /** Le rangement des documents de l'entreprise : chez qui il est proposé, et où il en est. */
  rangement?: EtatDuRangement;
  /** La lecture des rendez-vous de la personne : chez qui elle est proposée, et où elle en est. */
  rendezvous?: EtatDesRendezVous;
  /** Les dossiers que la personne ouvre à son assistant : chez qui c'est proposé, et ce qui est ouvert. */
  dossiers?: EtatDesDossiers;
  /** WhatsApp, pour le Dirigeant d'un espace où il est ouvert : ce qui est parti ce mois-ci, et le plafond. */
  whatsapp?: EtatWhatsApp | null;
  /** WhatsApp est-il ouvert à l'espace ? Dit à tous : c'est ce qui retire la ligne de « Bientôt ». */
  whatsappOuvert?: boolean;
  /** Pour quoi la personne revient de chez un fournisseur, quand ce n'est pas pour son agenda. */
  pour?: "documents" | "rendezvous" | "dossiers";
  /** Le logiciel ouvert à l'arrivée. Sert à la planche de charte. */
  panneau?: LogicielId;
  /** Pour la planche de charte seulement : ce que l'explorateur de dossiers montre, sans rien demander à personne. */
  temoinDesDossiers?: ReadonlyArray<{ id: string; nom: string }>;
}) {
  // L'état vit ICI, pas dans les panneaux : une tuile doit changer de mot au
  // moment même où son panneau change.
  const [agenda, setAgenda] = useState(agendaInitial);
  const [comptes, setComptes] = useState(comptesInitiaux);
  const [canaux, setCanaux] = useState(initiaux);
  const [rangement, setRangement] = useState(rangementInitial);
  const [rendezvous, setRendezVous] = useState(rendezVousInitiaux);
  const [dossiers, setDossiers] = useState(dossiersInitiaux);
  const [choisi, setChoisi] = useState<LogicielId | null>(() => panneau ?? logicielInitial({ retours, contacts }));
  // ⚠️  L'issue d'un parcours n'est dite QUE par la fonction pour laquelle la
  //     personne est partie : revenir d'avoir relié son Drive ne doit pas faire
  //     dire à l'agenda « la première mise à jour est en cours ».
  const retoursDeLAgenda = pour ? {} : retours;
  const retoursDuRangement = pour === "documents" ? retours : {};
  const retoursDesRendezVous = pour === "rendezvous" ? retours : {};
  const retoursDesDossiers = pour === "dossiers" ? retours : {};
  const zone = useRef<HTMLDivElement>(null);

  // Délier un compte emporte la lecture de ses rendez-vous, et referme ses
  // dossiers : les tuiles doivent le dire au même instant.
  const surComptes = (apres: EtatsDesComptes) => {
    setComptes(apres);
    setRendezVous((avant) => (avant ? sansLesComptesDelies(avant, apres) : avant));
    setDossiers((avant) => (avant ? dossiersSansLesComptesDelies(avant, apres) : avant));
  };

  const maj = (c: Canal) => setCanaux((avant) => avant.map((x) => (x.id === c.id ? c : x)));
  const retirer = (id: string) => setCanaux((avant) => avant.filter((x) => x.id !== id));
  const ajouter = (c: Canal) => setCanaux((avant) => [...avant, c]);

  const tuiles = tuilesLogiciels({ agenda, comptes, canaux, contacts, rangement, rendezvous, dossiers, estDirigeant, whatsappOuvert });
  const tuile = tuiles.find((t) => t.id === choisi) ?? null;
  const relies = DEJA_RELIES.filter((d) => !d.fonction || planAllows(plan, d.fonction));
  const bientot = pasEncorePour([
    ...FOURNISSEURS.filter((f) => comptes[f].ouvert),
    ...(courrierMicrosoft ? (["courrier-microsoft"] as const) : []),
    ...(receptionMicrosoft ? (["reception-microsoft"] as const) : []),
    ...(contacts?.fournisseurs ?? []).map((f) => `contacts-${f}` as const),
    ...(rangement?.fournisseurs ?? []).map((f) => `documents-${f}` as const),
    ...(rendezvous?.fournisseurs ?? []).map((f) => `rendezvous-${f}` as const),
    ...(dossiers?.fournisseurs ?? []).map((f) => `dossiers-${f}` as const),
    ...(whatsappOuvert ? (["whatsapp"] as const) : []),
  ]);

  const ouvrir = (id: LogicielId) => {
    setChoisi((avant) => (avant === id ? null : id));
    // Sur un petit écran, le panneau s'ouvre sous les tuiles, hors de vue : on y amène la personne.
    requestAnimationFrame(() => {
      const el = zone.current;
      if (!el) return;
      const haut = el.getBoundingClientRect().top;
      if (haut < 0 || haut > window.innerHeight * 0.6) el.scrollIntoView({ block: "start", behavior: mouvementReduit() ? "auto" : "smooth" });
    });
  };

  /** Une fonction du logiciel ouvert, avec son bloc d'avant. */
  const bloc = (cle: CleDeBranchement, id: LogicielId) => {
    switch (cle) {
      case "agenda":
        return <BlocAgenda etat={agenda} surEtat={setAgenda} comptes={comptes} surComptes={surComptes} retours={retoursDeLAgenda} />;
      case "rendezvous":
        return rendezvous ? <BlocRendezVous etat={rendezvous} surEtat={setRendezVous} surComptes={setComptes} retours={retoursDesRendezVous} /> : null;
      case "contacts":
        return contacts ? <BlocContacts etat={contacts} /> : null;
      case "dossiers":
        return dossiers ? <BlocDossiers etat={dossiers} surEtat={setDossiers} surComptes={setComptes} retours={retoursDesDossiers} temoin={temoinDesDossiers} /> : null;
      case "documents":
        return rangement ? <BlocRangement etat={rangement} surEtat={setRangement} retours={retoursDuRangement} /> : null;
      case "salons":
      case "automatisations": {
        const genre = LOGICIELS[id].genre!;
        const nom = LOGICIELS[id].nom;
        const auto = cle === "automatisations";
        return (
          <div className="space-y-3">
            <BlocCanaux
              famille={auto ? "automatisation" : "discussion"}
              genre={genre}
              titre={auto ? "Vos autres logiciels reçoivent les données" : `Un message dans ${nom}`}
              description={
                auto
                  ? "Une piste, une affaire gagnée, un paiement : Zapier, Make ou n8n le reçoivent, et le transmettent où vous voulez."
                  : "Une piste arrive, une affaire est gagnée, un paiement est reçu : votre équipe le voit dans les deux minutes."
              }
              libelleAjout={auto ? "Brancher" : `Brancher ${nom}`}
              canaux={canaux.filter((c) => c.genre === genre)}
              total={canaux.length}
              evenements={evenements}
              surMaj={maj}
              surSuppression={retirer}
              surCreation={ajouter}
              whatsapp={whatsapp}
            >
              {auto ? <CeQueRecoitVotreOutil exemple={EXEMPLE_WEBHOOK} /> : null}
            </BlocCanaux>
            <p className="flex items-start gap-2 px-1 text-[13px] leading-relaxed text-ink-muted">
              <Lock className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
              {auto
                ? "Votre outil reçoit les champs de la fiche, coordonnées comprises : ne branchez que des outils qui sont les vôtres."
                : "Un nom, un montant et un lien — jamais d'adresse e-mail ni de téléphone."}
            </p>
          </div>
        );
      }
    }
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {tuiles.map(({ id, etat }, i) => {
          const l = LOGICIELS[id];
          const actif = id === choisi;
          return (
            <button
              key={id}
              type="button"
              data-visite={`connecteurs-${id}`}
              aria-expanded={actif}
              aria-controls="panneau-logiciel"
              onClick={() => ouvrir(id)}
              style={{ "--delay": `${i * 40}ms` } as React.CSSProperties}
              className={`animate-rise group relative flex min-w-0 flex-col items-start gap-3 overflow-hidden rounded-3xl border bg-surface p-4 text-left transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${
                actif
                  ? "border-ink shadow-[0_18px_36px_-22px_rgba(16,24,40,0.55)]"
                  : "border-line hover:border-line-strong hover:shadow-[0_14px_30px_-18px_rgba(16,24,40,0.28)]"
              }`}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <LogoLogiciel id={id} />
                <Pastille ton={etat.ton}>{etat.libelle}</Pastille>
              </div>
              <span className="min-w-0 max-w-full">
                <span className="block text-[15px] font-semibold tracking-tight break-words text-ink">{l.nom}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{l.accroche}</span>
              </span>
            </button>
          );
        })}
      </div>

      {!estDirigeant ? (
        <p className="flex items-center gap-2 px-1 text-[13px] text-ink-muted">
          <Lock className="size-3.5 shrink-0 text-ink-faint" />
          Teams, Slack et les automatisations sont branchés par le Dirigeant, pour toute l&apos;entreprise.
        </p>
      ) : null}

      {/* ── Un panneau à la fois : celui du logiciel touché. ─────────────────── */}
      <div ref={zone} id="panneau-logiciel" className="scroll-mt-20">
        {tuile ? (
          <div key={tuile.id} className="animate-rise space-y-4">
            <div className="flex items-center gap-3">
              <LogoLogiciel id={tuile.id} taille="size-10" />
              <h2 className="min-w-0 flex-1 text-lg font-semibold tracking-tight text-ink">{LOGICIELS[tuile.id].nom}</h2>
              <button
                type="button"
                onClick={() => setChoisi(null)}
                aria-label="Fermer"
                className="grid size-9 place-items-center rounded-full text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </div>
            {tuile.fonctions.length > 1 ? (
              <div className="flex flex-wrap gap-1.5">
                {tuile.fonctions.map((f) => {
                  const { titre, icone: Icone } = FONCTIONS[f];
                  return (
                    <a
                      key={f}
                      href={`#fonction-${f}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-surface-2"
                    >
                      <Icone className="size-3.5 text-ink-muted" />
                      {titre}
                    </a>
                  );
                })}
              </div>
            ) : null}
            {tuile.fonctions.map((f) => (
              <section key={f} id={`fonction-${f}`} className="scroll-mt-24">
                {bloc(f, tuile.id)}
              </section>
            ))}
          </div>
        ) : null}
      </div>

      {/* ── Le reste, replié : on ne le lit que si on le cherche. ─────────────── */}
      <div className="space-y-2">
        <Repli titre="Déjà branché ailleurs dans NØDE OS" icone={Check}>
          <ul className="divide-y divide-line">
            {relies.map((d) => (
              <li key={d.nom} className="flex items-start gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{d.nom}</p>
                  <p className="text-[13px] leading-relaxed text-ink-muted">{d.detail}</p>
                </div>
                {d.href && (!d.dirigeant || estDirigeant) ? (
                  <Link
                    href={d.href}
                    className="group/lien inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-surface-2"
                  >
                    <span className="hidden sm:inline">{d.libelleLien}</span>
                    <ArrowUpRight className="size-4 text-ink-muted transition-transform duration-200 group-hover/lien:-translate-y-0.5 group-hover/lien:translate-x-0.5" />
                    <span className="sr-only sm:hidden">{d.libelleLien}</span>
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </Repli>
        {bientot.length > 0 ? (
          <Repli titre="Bientôt" icone={Clock}>
            <ul className="divide-y divide-line">
              {bientot.map((p) => (
                <li key={p.nom} className="px-5 py-3">
                  <p className="text-sm font-medium text-ink">{p.nom}</p>
                  <p className="text-[13px] leading-relaxed text-ink-muted">{p.pourquoi}</p>
                  {p.enAttendant ? <p className="mt-0.5 text-[13px] leading-relaxed text-ink">{p.enAttendant}</p> : null}
                </li>
              ))}
            </ul>
          </Repli>
        ) : null}
      </div>
    </div>
  );
}

/** Une section repliée en bas d'écran : un titre, le contenu à un clic. */
function Repli({ titre, icone: Icone, children }: { titre: string; icone: LucideIcon; children: React.ReactNode }) {
  return (
    <details className="group/repli overflow-hidden rounded-2xl border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 transition-colors hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <Icone className="size-4 shrink-0 text-ink-faint" />
        <span className="min-w-0 flex-1 text-sm font-medium text-ink">{titre}</span>
        <ChevronDown className="size-4 shrink-0 text-ink-faint transition-transform duration-200 group-open/repli:rotate-180" />
      </summary>
      <div className="animate-fade border-t border-line">{children}</div>
    </details>
  );
}

