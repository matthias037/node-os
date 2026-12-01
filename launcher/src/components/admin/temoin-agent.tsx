"use client";

import { useState } from "react";
import { FilAgent, type Ton } from "@/components/ia/fil-agent";
import { Constats } from "@/components/ia/constats";
import { MarkdownSimple } from "@/components/erp/markdown-simple";
import { appliquerEvenement, gesteRetouche, type BlocAgent, type EvenementBrut } from "@/lib/atelier/fil";
import type { Constat } from "@/lib/veille/types";

/**
 * Le fil d'un travail d'agent, sur la planche de charte.
 *
 * Données FICTIVES, aucun appel : les blocs sont produits par le même réducteur
 * que les vrais écrans, à partir d'événements écrits ici. Les deux boutons de
 * la carte d'accord rejouent ce que le serveur enverrait — de quoi juger la
 * carte dans ses trois états sans envoyer un seul message.
 */

const EVENEMENTS: EvenementBrut[] = [
  { type: "outil", appelId: "a1", nom: "lister_documents", apercu: "Lire la liste des « Sales Invoice »" },
  { type: "outil_fait", appelId: "a1", nom: "lister_documents", resume: "3 « Sales Invoice » lus.", ok: true },
  { type: "outil", appelId: "a2", nom: "creer_document", apercu: "Créer : relance « Rappeler Couverture Lemoine »" },
  {
    type: "outil_fait",
    appelId: "a2",
    nom: "creer_document",
    resume: "« CRM-TASK-2026-00018 » créé — relu, conforme.",
    ok: true,
    lien: { href: "/crm/relances/CRM-TASK-2026-00018", libelle: "Ouvrir la fiche" },
  },
  { type: "outil", appelId: "a3", nom: "lire_document", apercu: "Ouvrir « FAC-2026-00999 »" },
  { type: "outil_fait", appelId: "a3", nom: "lire_document", resume: "Ce document n'existe pas.", ok: false },
  {
    type: "morceau",
    texte:
      "Trois factures sont en retard, pour **9 120 €** : FAC-2026-00118 (Électricité Bernard), FAC-2026-00121 (SCI Les Tilleuls) et FAC-2026-00125 (Plomberie Henry). Voici les trois relances.",
    // Les fiches citées ET lues : un bouton chacune (le serveur les compose, `liens-cites.ts`).
    liens: [
      { href: "/erp/factures-vente/FAC-2026-00118", libelle: "Électricité Bernard" },
      { href: "/erp/factures-vente/FAC-2026-00121", libelle: "SCI Les Tilleuls" },
      { href: "/erp/factures-vente/FAC-2026-00125", libelle: "Plomberie Henry" },
    ],
  },
  {
    type: "validation",
    messageId: "g1",
    nom: "envoyer_email",
    titre: "Envoyer un e-mail",
    apercu: "Envoyer « Relance — facture FAC-2026-00118 » à compta@electricite-bernard.fr",
    details: [
      { libelle: "À", valeur: "compta@electricite-bernard.fr" },
      { libelle: "Objet", valeur: "Relance — facture FAC-2026-00118" },
      {
        libelle: "Message",
        valeur:
          "Bonjour,\n\nSauf erreur de notre part, la facture FAC-2026-00118 de 3 120 € reste à régler. Pourriez-vous nous indiquer où en est son paiement ?\n\nBien cordialement,\nMarie Durand",
      },
      { libelle: "Pièce jointe", valeur: "FAC-2026-00118 (PDF)" },
    ],
  },
  {
    type: "validation",
    messageId: "g2",
    nom: "envoyer_email",
    titre: "Envoyer un e-mail",
    apercu: "Envoyer « Relance — facture FAC-2026-00121 » à gestion@sci-tilleuls.fr",
    details: [
      { libelle: "À", valeur: "gestion@sci-tilleuls.fr" },
      { libelle: "Objet", valeur: "Relance — facture FAC-2026-00121" },
      { libelle: "Message", valeur: "Bonjour,\n\nIl reste 900 € à régler sur la facture FAC-2026-00121.\n\nBien cordialement,\nMarie Durand" },
    ],
  },
  {
    type: "validation",
    messageId: "g3",
    nom: "envoyer_email",
    titre: "Envoyer un e-mail",
    apercu: "Envoyer « Relance — facture FAC-2026-00125 » à henry@plomberie-henry.fr",
    details: [
      { libelle: "À", valeur: "henry@plomberie-henry.fr" },
      { libelle: "Objet", valeur: "Relance — facture FAC-2026-00125" },
      { libelle: "Message", valeur: "Bonjour,\n\nLa facture FAC-2026-00125 de 5 100 € est arrivée à échéance.\n\nBien cordialement,\nMarie Durand" },
    ],
  },
  { type: "fin", raison: "validation", bilan: { credits: 3, tours: 3, lectures: 2, ecritures: 1, echecs: 1, enAttente: 3 } },
].map((e) => (e.type === "validation" ? { ...e, modifiables: modifiablesDe(e.details) } : e));

/** L'objet et le texte d'un envoi fictif, retouchables comme sur un vrai. */
function modifiablesDe(details: unknown) {
  const d = (details as { libelle: string; valeur: string }[]) ?? [];
  const valeur = (libelle: string) => d.find((x) => x.libelle === libelle)?.valeur ?? "";
  return [
    { champ: "objet", libelle: "Objet", longueurMax: 300, valeur: valeur("Objet") },
    { champ: "message", libelle: "Message", multiligne: true, longueurMax: 20000, valeur: valeur("Message") },
  ];
}

/** Ce qu'une correction par message donne : l'ancienne carte caduque, une nouvelle carte. */
const CORRECTION = "Ajoutez le lien de notre site node-tech.eu à chaque message.";
function correctionDe(blocs: BlocAgent[]): EvenementBrut[] {
  const enAttente = blocs.flatMap((b) => (b.genre === "lot" ? b.gestes.filter((g) => g.etat === "attente") : []));
  return [
    ...enAttente.map((g) => ({ type: "geste", messageId: g.messageId, etat: "remplace" })),
    ...enAttente.map((g, i) => {
      const details = g.details.map((x) =>
        x.libelle === "Message" ? { ...x, valeur: x.valeur.replace(/\n\nBien cordialement/, "\n\nNotre site : https://node-tech.eu\n\nBien cordialement") } : x,
      );
      return {
        type: "validation",
        messageId: `${g.messageId}-bis${i}`,
        nom: g.nom,
        titre: g.titre,
        apercu: g.apercu,
        details,
        modifiables: modifiablesDe(details),
      };
    }),
    { type: "fin", raison: "validation", bilan: { credits: 1, tours: 1, lectures: 0, ecritures: 0, echecs: 0, enAttente: enAttente.length } },
  ];
}

const DEPART: BlocAgent[] = EVENEMENTS.reduce<BlocAgent[]>(
  (blocs, e) => appliquerEvenement(blocs, e),
  [{ genre: "moi", texte: "Relance les clients dont la facture est en retard.", pieces: ["balance-agee.xlsx"] }],
);

const CONSTATS: Constat[] = [
  {
    cle: "erp.factures_en_retard",
    logiciel: "erp",
    titre: "3 factures sont en retard de paiement",
    detail: "9 120 € restent dus.",
    action: "Préparer les relances",
    consigne: "",
    lien: { href: "/erp/factures-vente", libelle: "Voir les factures" },
  },
  {
    cle: "crm.pistes_jamais_contactees",
    logiciel: "crm",
    titre: "12 pistes n'ont jamais été contactées",
    detail: "Créées il y a plus de trois jours, toujours à l'état « Nouvelle ».",
    action: "Préparer le premier contact",
    consigne: "",
    lien: { href: "/crm/pistes", libelle: "Voir les pistes" },
  },
];

export function TemoinAgent({ ton }: { ton: Ton }) {
  const [blocs, setBlocs] = useState<BlocAgent[]>(DEPART);

  function trancher(accord: boolean, gestes?: string[]) {
    // Les gestes de la carte qui attend — la première, ou celle d'une correction.
    const ids = blocs.flatMap((b) => (b.genre === "lot" ? b.gestes.filter((g) => g.etat === "attente").map((g) => g.messageId) : []));
    const retenus = new Set(accord ? (gestes ?? ids) : []);
    // « Ne rien faire » : le serveur écarte tout et s'arrête, sans rappeler le
    // modèle — aucune étape, aucun crédit (`RIEN_FAIT`, `boucle.ts`).
    if (retenus.size === 0) {
      const refus: EvenementBrut[] = [
        ...ids.map((g) => ({ type: "geste", messageId: g, etat: "ecarte" })),
        { type: "morceau", texte: "Entendu : je n'ai rien fait de ce que je proposais." },
        { type: "fin", raison: "termine", bilan: { credits: 0, tours: 0, lectures: 0, ecritures: 0, echecs: 0, enAttente: 0 } },
      ];
      setBlocs((b) => refus.reduce<BlocAgent[]>((acc, e) => appliquerEvenement(acc, e), b));
      return;
    }
    const suite: EvenementBrut[] = [
      ...ids.filter((g) => !retenus.has(g)).map((g) => ({ type: "geste", messageId: g, etat: "ecarte" })),
      ...ids
        .filter((g) => retenus.has(g))
        .map((g, i) =>
          i === 1
            ? { type: "geste", messageId: g, etat: "echec", resume: "La boîte d'envoi est devenue indisponible." }
            : { type: "geste", messageId: g, etat: "fait", resume: "Message parti, vérifié dans la file d'envoi." },
        ),
      {
        type: "morceau",
        texte: "Les relances cochées sont traitées ; le détail est sur la carte.\n\nSouhaitez-vous que je crée une relance pour vendredi ?",
      },
      { type: "avertissement", message: "Exemple d'avertissement : cette réponse annonce une action, mais rien n'a été écrit ni envoyé pendant ce travail." },
      { type: "fin", raison: "termine", bilan: { credits: 1, tours: 1, lectures: 0, ecritures: retenus.size, echecs: 0, enAttente: 0 } },
    ];
    setBlocs((b) => suite.reduce<BlocAgent[]>((acc, e) => appliquerEvenement(acc, e), b));
  }

  /** Une retouche à la main : ce que le serveur rendrait, recomposé ici. */
  async function retoucher(messageId: string, valeurs: Record<string, string>): Promise<string | null> {
    setBlocs((b) =>
      gesteRetouche(b, messageId, {
        details: (() => {
          const g = b.flatMap((x) => (x.genre === "lot" ? x.gestes : [])).find((x) => x.messageId === messageId);
          return (g?.details ?? []).map((d) =>
            d.libelle === "Objet" && valeurs.objet !== undefined
              ? { ...d, valeur: valeurs.objet }
              : d.libelle === "Message" && valeurs.message !== undefined
                ? { ...d, valeur: valeurs.message }
                : d,
          );
        })(),
        modifiables: (() => {
          const g = b.flatMap((x) => (x.genre === "lot" ? x.gestes : [])).find((x) => x.messageId === messageId);
          return (g?.modifiables ?? []).map((c) => ({ ...c, valeur: valeurs[c.champ] ?? c.valeur }));
        })(),
      }),
    );
    return null;
  }

  /** Une correction écrite pendant que la carte attend. */
  function corriger() {
    setBlocs((b) => correctionDe(b).reduce<BlocAgent[]>((acc, e) => appliquerEvenement(acc, e), [...b, { genre: "moi", texte: CORRECTION }]));
  }

  /** Le bouton de la suite proposée : ce qu'enverrait l'écran, et une réponse d'exemple. */
  function suivre(consigne: string) {
    setBlocs((b) =>
      [
        { type: "morceau", texte: "Exemple : la relance est créée pour vendredi.", liens: [{ href: "/crm/relances/CRM-TASK-2026-00019", libelle: "Rappeler Couverture Lemoine" }] },
        { type: "fin", raison: "termine", bilan: { credits: 1, tours: 1, lectures: 0, ecritures: 1, echecs: 0, enAttente: 0 } },
      ].reduce<BlocAgent[]>((acc, e) => appliquerEvenement(acc, e), [...b, { genre: "moi", texte: consigne }]),
    );
  }

  return (
    <div className="space-y-4">
      <Constats constats={CONSTATS} ton={ton} occupe={false} onPreparer={() => undefined} />
      <FilAgent
        blocs={blocs}
        ton={ton}
        occupe={false}
        rendreTexte={(t) => <MarkdownSimple texte={t} />}
        onTrancher={trancher}
        onRetoucher={retoucher}
        onSuite={suivre}
      />
      <div className="flex flex-wrap gap-4">
        <button
          type="button"
          onClick={corriger}
          className="text-xs font-medium text-ink-muted underline-offset-2 hover:underline"
        >
          Corriger par un message
        </button>
        <button
          type="button"
          onClick={() => setBlocs(DEPART)}
          className="text-xs font-medium text-ink-muted underline-offset-2 hover:underline"
        >
          Remettre la carte en attente
        </button>
      </div>
    </div>
  );
}
