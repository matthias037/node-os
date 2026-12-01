"use client";

import { RelectureDuCarnet } from "@/components/ia/contacts-import";
import type { Carnet } from "@/lib/contacts/depot";
import type { EtatDesContacts } from "@/lib/contacts/etat";

/**
 * L'import des contacts, sur la planche de charte.
 *
 * ── Pourquoi un témoin ──────────────────────────────────────────────────────
 *
 * L'écran réel demande une session, l'import ouvert à l'espace, et un vrai
 * carnet lu chez Google ou Microsoft. Celui-ci est inventé : un carnet comme en
 * ont les gens — des clients, un fournisseur, sa mère et son médecin — pour
 * voir d'un coup ce que la relecture donne à trier.
 *
 * ⚠️  RIEN N'EST LU NI ÉCRIT. « Ajouter » passe ici par un faux CRM (`fauxCrm`),
 *     qui ne fait qu'attendre puis répondre : on y voit une réussite, un
 *     doublon et un refus. Les personnes et les adresses sont inventées
 *     (domaines « .example »).
 */

const LIEN_D_APPROBATION = "https://node-os.fr/api/microsoft365/approbation?e=m365a.EXEMPLE.ne-mene-nulle-part";

/** Chez le Dirigeant : Google ouvert, et un carnet lu ce matin qui attend sa relecture. */
export const CONTACTS_AVEC_CARNET: EtatDesContacts = {
  fournisseurs: ["google"],
  enAttente: [
    { fournisseur: "google", compte: "marie.durand@atelier-durand.example", nombre: 12, tronque: false, creeLe: "2026-10-07T07:40:00.000Z", expireLe: "2026-10-08T07:40:00.000Z" },
  ],
  approuveLe: null,
  lienDApprobation: null,
};

/** Chez un salarié : Outlook ouvert, l'accord de l'administrateur à obtenir d'abord. */
export const CONTACTS_OUTLOOK_A_APPROUVER: EtatDesContacts = {
  fournisseurs: ["microsoft"],
  enAttente: [],
  approuveLe: null,
  lienDApprobation: LIEN_D_APPROBATION,
};

/** Les deux carnets ouverts, l'administrateur Microsoft 365 a déjà approuvé. */
export const CONTACTS_DEUX_CARNETS: EtatDesContacts = {
  fournisseurs: ["microsoft", "google"],
  enAttente: [],
  approuveLe: "2026-10-06T15:12:00.000Z",
  lienDApprobation: LIEN_D_APPROBATION,
};

const c = (prenom: string, nom: string, o: Partial<Carnet["contacts"][number]> = {}): Carnet["contacts"][number] => ({
  prenom,
  nom,
  organisation: "",
  fonction: "",
  email: "",
  telephone: "",
  ...o,
});

const CARNET: Carnet = {
  fournisseur: "google",
  compte: "marie.durand@atelier-durand.example",
  nombre: 12,
  tronque: false,
  creeLe: "2026-10-07T07:40:00.000Z",
  expireLe: "2026-10-08T07:40:00.000Z",
  // Dans l'ordre où le carnet est rendu : par nom, puis prénom.
  contacts: [
    c("Atelier du Bois", "", { telephone: "02 31 00 00 00" }),
    c("Élise", "Bernard", { organisation: "Bernard Charpente", fonction: "Gérante", email: "elise@bernard-charpente.example", telephone: "+33612345601" }),
    c("Karim", "Benali", { organisation: "Mairie de Bayeux", fonction: "Services techniques", email: "k.benali@mairie-bayeux.example" }),
    c("Sophie", "Colin", { email: "sophie.colin@gmail.com", telephone: "06 12 34 56 02" }),
    c("Dr", "Delorme", { telephone: "02 31 22 22 22" }),
    c("Paul", "Durand", { organisation: "Durand Maçonnerie", email: "paul@durand-maconnerie.example", telephone: "+33612345603" }),
    c("Maman", "", { email: "jacqueline.durand@orange.fr", telephone: "06 12 34 56 04" }),
    c("Jérôme", "Lefèvre", { organisation: "Point P Bayeux", fonction: "Commercial", email: "j.lefevre@pointp.example", telephone: "02 31 33 33 33" }),
    c("Hélène", "Martin", { organisation: "Menuiserie Martin", fonction: "Gérante", email: "helene@menuiserie-martin.example", telephone: "+33612345605" }),
    c("Thomas", "Petit", { email: "thomas@cabinet-petit.example" }),
    c("Nadia", "Roussel", { organisation: "Roussel Immobilier", fonction: "Négociatrice", email: "nadia.roussel@roussel-immo.example", telephone: "06 12 34 56 06 (bureau)" }),
    c("Luc", "Simon", { email: "luc.simon@free.fr" }),
  ],
};

/**
 * Un faux CRM, pour voir ce que l'écran fait d'une réussite, d'un doublon et
 * d'un refus — les trois sorts possibles d'un contact. Rien n'est écrit nulle
 * part : il attend un instant, puis répond d'après le contact.
 */
async function fauxCrm(valeurs: Record<string, string>): Promise<{ ok: boolean; existant?: boolean; message: string }> {
  await new Promise((r) => setTimeout(r, 380));
  if (valeurs.first_name === "Karim") return { ok: true, existant: true, message: "Déjà dans vos pistes, sous « Karim Benali » : rien n'a été ajouté." };
  if (valeurs.first_name === "Nadia") return { ok: false, message: "La piste n'a pas été ajoutée : le téléphone « 06 12 34 56 06 (bureau) » n'est pas valide." };
  return { ok: true, message: `Piste « ${valeurs.first_name} » ajoutée.` };
}

export function TemoinRelectureDesContacts() {
  return (
    <div className="grid gap-10 xl:grid-cols-2">
      <div id="temoin-contacts-relecture" className="space-y-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Au retour de chez Google — douze contacts à trier (ajout simulé)</p>
        <RelectureDuCarnet carnet={CARNET} ouverts={["google"]} retour={{ fournisseur: "google", issue: "pret" }} creer={fauxCrm} />
      </div>
      <div className="space-y-10">
        <div id="temoin-contacts-refus" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">L&apos;autorisation n&apos;a pas été donnée — on peut réessayer</p>
          <RelectureDuCarnet carnet={null} ouverts={["google"]} retour={{ fournisseur: "google", issue: "contacts_refuses" }} />
        </div>
        <div id="temoin-contacts-pas-active" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Le défaut est chez nous — réessayer n&apos;y changerait rien</p>
          <RelectureDuCarnet carnet={null} ouverts={["google"]} retour={{ fournisseur: "google", issue: "pas_active" }} />
        </div>
        <div id="temoin-contacts-rien" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Aucun carnet en attente</p>
          <RelectureDuCarnet carnet={null} ouverts={["microsoft", "google"]} retour={null} />
        </div>
      </div>
    </div>
  );
}
