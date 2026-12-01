import Link from "next/link";
import { Ban, Folder, Inbox, ListFilter, Send, Settings2, Star, Trash2 } from "lucide-react";
import { NouveauDossier } from "@/components/mail/dossiers";
import { Avatar } from "@/components/mail/avatar";
import { PastilleNombre } from "@/components/mail/pastille-nombre";
import { phraseDesNouveaux, texteDeLaPastille } from "@/lib/mail/nouveautes-calcul";
import type { Boite } from "@/lib/mail/depot";
import type { VueMail } from "@/lib/mail/messages";
import type { DossierMail } from "@/lib/mail/dossiers";

/**
 * Les cinq vues, et ce que chacune contient VRAIMENT.
 *
 * ⚠️  « Corbeille » et « Indésirables » ne sont PAS les dossiers du serveur du
 *     client : nous ne relevons qu'INBOX, et aucun dossier distant n'arrive
 *     jamais. Ce sont les messages que NØDE OS y a mis. Le libellé secondaire le
 *     dit, parce qu'un utilisateur qui vide sa corbeille ici et la retrouve
 *     pleine dans Gmail conclurait que le logiciel ne fait pas ce qu'il annonce.
 *
 * ⚠️  Et il n'y a PAS de « Brouillons ». Frappe n'a aucune notion de brouillon
 *     d'e-mail, et le fabriquer avec un message non envoyé produirait une
 *     Communication marquée « envoyée » et invisible dans nos listes. Un dossier
 *     vide qui ne se remplit jamais est pire qu'un dossier absent : on y
 *     chercherait un texte qu'on a écrit.
 */
const VUES_RAIL: { id: VueMail; libelle: string; detail: string; icone: typeof Inbox }[] = [
  { id: "reception", libelle: "Boîte de réception", detail: "Messages reçus", icone: Inbox },
  // ⚠️  « Suivis » est PERSONNEL, à la différence des quatre autres. L'étoile
  //     d'un collègue sur une boîte partagée ne paraît pas ici — le détail le
  //     dit, sans quoi on croirait la liste incomplète.
  { id: "suivis", libelle: "Messages suivis", detail: "Vos étoiles", icone: Star },
  { id: "envoyes", libelle: "Messages envoyés", detail: "Partis d'ici", icone: Send },
  { id: "corbeille", libelle: "Corbeille", detail: "Mis à la corbeille ici", icone: Trash2 },
  // « ou par votre hébergeur » : un objet que le serveur du client a lui-même
  // marqué « [SPAM] » y est rangé à l'arrivée — voir `lib/mail/tri-regles.ts`.
  { id: "indesirables", libelle: "Indésirables", detail: "Marqués ici, ou par votre hébergeur", icone: Ban },
];

/**
 * La colonne des boîtes, à gauche.
 *
 * ── Pourquoi une colonne et non des onglets ─────────────────────────────────
 *
 * Les onglets de la première version tenaient tant qu'il y avait deux boîtes.
 * Une PME en a trois ou quatre — la sienne, `contact@`, `compta@`, parfois
 * `sav@` — et des onglets qui débordent se replient mal, cachent celui qu'on
 * cherche, et n'ont nulle part où mettre un compteur.
 *
 * La colonne est aussi ce que tout le monde connaît : c'est là que se trouvent
 * les dossiers dans Gmail, Outlook et Thunderbird. On ne fait pas mieux qu'une
 * habitude acquise.
 */
export function RailBoites({
  nouveaux,
  boites,
  active,
  vue,
  recherche,
  dossiers = [],
  dossierActif = null,
}: {
  /**
   * Les nouveaux messages par boîte, comptés par le serveur.
   *
   * ⚠️  La boîte AFFICHÉE n'y figure pas : son repère avance au moment où la
   *     liste est rendue (`/mail/page.tsx`), et une pastille sur la boîte qu'on
   *     est en train de lire serait du bruit.
   */
  nouveaux?: Record<string, number>;
  boites: Boite[];
  active: string | null;
  vue: VueMail;
  /** Conservée dans les liens : changer de boîte ne doit pas perdre la recherche. */
  recherche: string;
  /** Les dossiers des boîtes que la personne lit (18/10/2026). */
  dossiers?: DossierMail[];
  dossierActif?: string | null;
}) {
  const lien = (params: { boite?: string | null; vue?: VueMail; dossier?: string }) => {
    const p = new URLSearchParams();
    const b = params.boite === undefined ? active : params.boite;
    const v = params.vue ?? (vue === "dossier" ? "reception" : vue);
    if (b) p.set("boite", b);
    if (v !== "reception") p.set("vue", v);
    if (v === "dossier" && params.dossier) p.set("dossier", params.dossier);
    if (recherche) p.set("q", recherche);
    const q = p.toString();
    return q ? `/mail?${q}` : "/mail";
  };

  return (
    <div className="flex h-full flex-col gap-1 overflow-y-auto p-3">
      {VUES_RAIL.map((v) => (
        <Entree
          key={v.id}
          href={lien({ vue: v.id })}
          actif={vue === v.id}
          libelle={v.libelle}
          detail={v.detail}
          Icone={v.icone}
        />
      ))}

      {/* Les boîtes ne sont proposées qu'à partir de deux : un filtre qui
          n'offre qu'un choix n'est pas un filtre. */}
      {boites.length > 1 ? (
        <>
          <p className="mt-4 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
            Mes boîtes
          </p>
          <Entree
            href={lien({ boite: null })}
            actif={!active}
            libelle="Toutes"
            detail={`${boites.length} boîtes`}
            Icone={Inbox}
          />
          {boites.map((b) => (
            <Entree
              key={b.id}
              href={lien({ boite: b.id })}
              actif={active === b.id}
              libelle={b.libelle}
              detail={b.adresse}
              compteur={
                <PastilleNombre
                  texte={texteDeLaPastille(nouveaux?.[b.id] ?? 0)}
                  dit={phraseDesNouveaux(nouveaux?.[b.id] ?? 0)}
                />
              }
              // Chaque boîte a SA couleur, et la garde : on la reconnaît sans lire son nom.
              pastille={<Avatar nom={b.libelle} adresse={b.adresse} taille="rail" />}
            />
          ))}
        </>
      ) : null}

      {/* ── Les dossiers (18/10/2026) ──────────────────────────────────────
          Communs à ceux qui partagent la boîte. Un message rangé quitte la
          réception ; « Retirer du dossier » l'y remet. Le nom de la boîte
          n'est dit que s'il y en a plusieurs. */}
      <p className="mt-4 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
        Dossiers
      </p>
      {dossiers.map((d) => (
        <Entree
          key={d.id}
          href={lien({ vue: "dossier", dossier: d.id, boite: null })}
          actif={vue === "dossier" && dossierActif === d.id}
          libelle={d.nom}
          detail={boites.length > 1 ? d.boiteLibelle : "Rangé ici"}
          Icone={Folder}
        />
      ))}
      <NouveauDossier boites={boites.map((b) => ({ id: b.id, libelle: b.libelle }))} boiteParDefaut={active} />

      <Link
        href="/settings/messagerie/tri"
        className="mt-auto flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-ink/75 transition-colors hover:bg-surface hover:text-ink"
      >
        <ListFilter className="size-4 shrink-0" />
        Mes règles de tri
      </Link>
      <Link
        href="/settings/messagerie"
        data-visite="mail-reglages"
        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-ink/75 transition-colors hover:bg-surface hover:text-ink"
      >
        <Settings2 className="size-4 shrink-0" />
        Régler mes boîtes
      </Link>
    </div>
  );
}

/**
 * Une entrée du rail.
 *
 * L'entrée choisie est une carte blanche posée sur le fond teinté du rail, son
 * icône à la couleur de NØDE : on voit où l'on est sans chercher. Les autres
 * gardent une encre franche — le gris pâle d'avant rendait toute la colonne
 * fade, et ses détails passaient sous le seuil de lecture.
 */
function Entree({
  href,
  actif,
  libelle,
  detail,
  Icone,
  pastille,
  compteur,
}: {
  href: string;
  actif: boolean;
  libelle: string;
  detail: string;
  /** L'icône d'une vue… */
  Icone?: typeof Inbox;
  /** …ou la pastille d'une boîte, à sa couleur. */
  pastille?: React.ReactNode;
  /** Le nombre de nouveaux messages, à droite. */
  compteur?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={actif ? "page" : undefined}
      className={`flex items-start gap-2.5 rounded-lg px-3 py-2 transition-colors ${
        actif
          ? "bg-surface text-ink shadow-[0_1px_3px_rgba(16,24,40,0.10)] ring-1 ring-line-strong"
          : "text-ink/80 hover:bg-surface/70 hover:text-ink"
      }`}
    >
      {pastille ?? (Icone ? <Icone className={`mt-0.5 size-4 shrink-0 ${actif ? "text-accent" : "text-ink-muted"}`} /> : null)}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[13px] ${actif ? "font-semibold" : "font-medium"}`}>
          {libelle}
        </span>
        <span className="block truncate text-[11px] text-ink-muted">{detail}</span>
      </span>
      {compteur}
    </Link>
  );
}
