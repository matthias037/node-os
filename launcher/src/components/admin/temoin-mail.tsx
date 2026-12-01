"use client";

import { AucunMessageChoisi, LectureMessage } from "@/components/mail/lecture-message";
import { ListeMessages } from "@/components/mail/liste-messages";
import { RailBoites } from "@/components/mail/rail-boites";
import { CarteRendezVous } from "@/components/mail/rendez-vous-propose";
import { TitreMail } from "@/components/mail/titre-mail";
import type { Boite } from "@/lib/mail/depot";
import type { MessageComplet, MessageResume } from "@/lib/mail/messages";

/**
 * NØDE Mail sur la planche de charte : les trois colonnes, avec un message
 * ouvert, puis l'état d'une liste sans message choisi.
 *
 * L'écran réel demande une session, des boîtes raccordées et le site Frappe du
 * client. Rien de cela ici : des boîtes et des messages INVENTÉS — personnes,
 * entreprises et adresses fictives — pour juger l'écran sans ouvrir la boîte de
 * personne.
 *
 * ⚠️  RIEN N'EST LU NI ÉCRIT. Les gestes (étoile, rangement, réponse) appellent
 *     les vraies routes, qui refusent faute de session.
 */

const boite = (id: string, libelle: string, adresse: string): Boite => ({
  id,
  adresse,
  libelle,
  portee: "partagee",
  proprietaire: null,
  proprietaireNom: null,
  entrant: true,
  sortant: true,
  creerProspect: false,
  adressageDirect: false,
  suiviOuverture: false,
  compteFrappe: null,
  transport: "frappe",
  etat: "active",
  etatDetail: null,
  signature: null,
  signatureActive: false,
  signatureTitulaire: null,
  membres: [],
});

const BOITES: Boite[] = [
  boite("contact", "Contact", "contact@atelier-durand.fr"),
  boite("paul", "Paul Durand", "paul@atelier-durand.fr"),
  boite("compta", "Comptabilité", "compta@atelier-durand.fr"),
];

const aujourdhui = (heure: string) => `${new Date().toISOString().slice(0, 10)} ${heure}`;

const message = (m: Partial<MessageResume> & Pick<MessageResume, "id" | "objet" | "expediteur" | "date">): MessageResume => ({
  expediteurNom: null,
  destinataires: "contact@atelier-durand.fr",
  recu: true,
  piecesJointes: false,
  boite: "contact",
  lienDoctype: null,
  lienNom: null,
  ouvertureSignalee: false,
  ouvertureSignaleeLe: null,
  entreLe: null,
  ...m,
});

const MESSAGES: MessageResume[] = [
  message({
    id: "m1",
    objet: "Re : Devis DEV-2026-0142 — escalier en chêne",
    expediteur: "c.martin@menuiserie-martin.example",
    expediteurNom: "Claire Martin",
    date: aujourdhui("09:42:00"),
    lienDoctype: "Quotation",
    lienNom: "DEV-2026-0142",
  }),
  message({
    id: "m2",
    objet: "Disponibilités pour le chantier de Caen",
    expediteur: "thomas@bernard-renovation.example",
    expediteurNom: "Thomas Bernard",
    date: aujourdhui("08:15:00"),
  }),
  message({
    id: "m3",
    objet: "Votre devis DEV-2026-0139",
    expediteur: "contact@atelier-durand.fr",
    destinataires: "achats@leroy-batiment.example",
    recu: false,
    piecesJointes: true,
    date: "2026-10-13 17:02:00",
  }),
  message({
    id: "m4",
    objet: "Commande de panneaux CP 18 mm",
    expediteur: "commandes@atelier-roux.example",
    expediteurNom: "Atelier Roux",
    piecesJointes: true,
    date: "2026-10-13 11:20:00",
  }),
  message({
    id: "m5",
    objet: "Facture FA-2026-0087 réglée",
    expediteur: "sofia.lambert@cabinet-lambert.example",
    expediteurNom: "Sofia Lambert",
    date: "2026-10-12 15:48:00",
    lienDoctype: "Sales Invoice",
    lienNom: "FA-2026-0087",
  }),
  message({
    id: "m6",
    objet: "Question sur la garantie de la porte d'entrée",
    expediteur: "n.moreau@exemple-mail.example",
    expediteurNom: "Nathalie Moreau",
    date: "2026-10-10 09:05:00",
  }),
  message({
    id: "m7",
    objet: "Rendez-vous de métré jeudi 16",
    expediteur: "julien.petit@exemple-mail.example",
    expediteurNom: "Julien Petit",
    date: "2026-10-09 18:30:00",
  }),
];

const OUVERT: MessageComplet = {
  ...MESSAGES[0],
  destinataires: "contact@atelier-durand.fr",
  copie: "paul@atelier-durand.fr",
  repondA: null,
  texteBrut: null,
  contenuHtml:
    "<p>Bonjour,</p><p>Merci pour votre devis. Nous validons l'escalier en chêne massif, avec la main courante en option.</p><p>Pouvez-vous passer prendre les cotes jeudi 22 octobre à 9 h, 12 rue des Tanneurs à Bayeux ?</p><p>Bien cordialement,<br>Claire Martin<br>Menuiserie Martin</p>",
};

/**
 * Ce que l'IA proposerait pour ce message. Les liens ne mènent nulle part, et
 * « Ajouter à mon agenda » appelle la vraie route, qui refuse faute de session.
 */
const PROPOSITION = (
  <CarteRendezVous
    saisie={{
      titre: "Prise de cotes chez Menuiserie Martin",
      jour: "2026-10-22",
      dernierJour: null,
      debut: "09:00",
      fin: null,
      lieu: "12 rue des Tanneurs, Bayeux",
      visio: null,
      note: "D'après l'e-mail « Re : Devis DEV-2026-0142 » de Claire Martin, reçu dans NØDE OS.",
      origine: null,
    }}
    titre="Prise de cotes chez Menuiserie Martin"
    quand="jeudi 22 octobre · 9 h"
    lieu="12 rue des Tanneurs, Bayeux"
    visio={null}
    liens={{ google: "#", outlook: "#", "outlook-com": "#" }}
    ics=""
    nomFichier="prise-de-cotes.ics"
  />
);

export function TemoinMail() {
  const cadre = "flex h-[640px] overflow-hidden rounded-2xl border border-line bg-canvas";

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Un message ouvert</p>
        <div className="overflow-hidden rounded-2xl border border-line">
          <div className="flex h-14 items-center gap-3 border-b border-line-strong bg-surface px-4">
            <TitreMail />
          </div>
          <div className="flex h-[640px] bg-canvas">
            <aside className="w-60 shrink-0 border-r border-line-strong bg-surface-2">
              <RailBoites boites={BOITES} active={null} vue="reception" recherche="" />
            </aside>
            <div className="flex w-96 shrink-0 flex-col border-r border-line-strong bg-surface">
              <ListeMessages
                messages={MESSAGES}
                total={MESSAGES.length}
                page={1}
                parPage={50}
                boite={null}
                vue="reception"
                categorie="principal"
                recherche=""
                selection="m1"
                suivis={["m2"]}
                nouveaux={["m2", "m3"]}
              />
            </div>
            <main className="flex min-w-0 flex-1 flex-col bg-surface">
              <LectureMessage
                message={OUVERT}
                pieces={[]}
                boite={{ id: "contact", peutEnvoyer: true, suiviActif: false }}
                expediteurs={[{ id: "contact", adresse: "contact@atelier-durand.fr", libelle: "Contact" }]}
                retour="/mail"
                prospect={{ adresse: OUVERT.expediteur, nom: "Claire Martin", href: "/crm/pistes" }}
                propositions={PROPOSITION}
              />
            </main>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Aucun message choisi</p>
        <div className={cadre}>
          <div className="flex w-96 shrink-0 flex-col border-r border-line-strong bg-surface">
            <ListeMessages
              messages={MESSAGES.slice(1, 5)}
              total={4}
              page={1}
              parPage={50}
              boite="compta"
              vue="envoyes"
              categorie={null}
              recherche=""
              selection={null}
              suivis={[]}
              nouveaux={[]}
            />
          </div>
          <main className="flex min-w-0 flex-1 flex-col bg-surface">
            <AucunMessageChoisi />
          </main>
        </div>
      </div>
    </div>
  );
}
