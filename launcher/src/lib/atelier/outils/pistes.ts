import "server-only";

import { contactDesigne, type ContactLu, type EntrepriseLue } from "@/lib/atelier/provenance";
import {
  enregistrerOutil,
  OutilRefuseError,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";

/**
 * Faire une piste du CRM de chaque contact trouvé sur le web — en UN appel.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI LE MODÈLE NE RECOPIE PLUS LES COORDONNÉES
 * ════════════════════════════════════════════════════════════════════════════
 *
 * « Trouve les journaux de Bayeux et crée une piste pour chacun » demandait au
 * modèle un appel de création par contact, où il recopiait le nom, l'adresse, le
 * téléphone et le site rendus par la recherche. Comparaison du 04/10/2026 :
 *
 *   • Mistral Medium et Large recopient juste ;
 *   • les trois modèles qui servent le travail courant, eux, ratent une fois sur
 *     deux — l'adresse d'un contact posée sur un autre, le champ laissé vide, et
 *     pour l'un d'eux une adresse INVENTÉE (« contact@… ») que la recherche
 *     n'avait pas rendue.
 *
 * C'est le défaut que « ecrire_aux_contacts » a réglé pour les messages, et la
 * même réponse : le modèle NOMME les contacts qu'il retient, le code reprend
 * leurs coordonnées là où elles ont été lues (`contactsDuWeb`). Une adresse
 * recopiée à la main est une adresse qu'on peut se tromper à recopier.
 *
 * Chaque piste reste un geste « creer_document » ordinaire : le contrôle des
 * doublons, la frontière et la carte d'accord — une ligne par piste, que la
 * personne peut décocher — sont ceux de toute création.
 */

const PISTES_MAX = 30;

/**
 * Un candidat à devenir piste : un contact trouvé sur le web, une entreprise lue
 * au registre (`entreprises_autour_de`) — ou les deux, réunis par leur nom.
 *
 * Sa demande du 14/10/2026 : « les entreprises autour de Bayeux qui ne sont pas
 * encore dans le CRM ». Le registre donne l'adresse, le web l'e-mail : la piste
 * porte les deux, et le modèle n'en recopie aucun.
 */
export interface CandidatPiste extends ContactLu {
  postale?: { adresse: string; code_postal: string; ville: string };
}

/** Les contacts du web et les entreprises du registre, réunis : même nom, une seule piste. PUR. */
export function candidatsDePistes(web: readonly ContactLu[], registre: readonly EntrepriseLue[]): CandidatPiste[] {
  const sortie: CandidatPiste[] = web.map((c) => ({ ...c }));
  for (const e of registre) {
    const postale = { adresse: e.adresse, code_postal: e.code_postal, ville: e.ville };
    const meme = contactDesigne(e.nom, sortie);
    if (meme) meme.postale = postale;
    else sortie.push({ nom: e.nom, site: "", adresse: null, telephone: null, horsDuLieu: false, postale });
  }
  return sortie;
}

/** Les valeurs d'une piste, pour ce contact — et rien qu'il n'ait publié. */
export function pisteDuContact(c: CandidatPiste): Record<string, string> {
  return {
    // `first_name` est le seul champ obligatoire d'une piste : pour un journal ou
    // une entreprise, c'est son nom — la convention des pistes créées par
    // l'assistant (`agents/donnees-execution.ts`).
    first_name: c.nom,
    organization: c.nom,
    ...(c.adresse ? { email: c.adresse } : {}),
    ...(c.telephone ? { mobile_no: c.telephone } : {}),
    ...(c.site ? { website: c.site } : {}),
    // L'adresse du registre : celle que la carte du CRM saura placer.
    ...(c.postale?.adresse ? { nodeos_adresse: c.postale.adresse } : {}),
    ...(c.postale?.code_postal ? { nodeos_code_postal: c.postale.code_postal } : {}),
    ...(c.postale?.ville ? { nodeos_ville: c.postale.ville } : {}),
  };
}

/**
 * Les contacts retenus : ceux que le modèle nomme, ou tous ceux du lieu demandé.
 *
 * Séparé de l'outil pour se tester sans boucle.
 */
export function contactsRetenus<C extends ContactLu>(demandes: unknown, trouves: readonly C[]): C[] {
  if (trouves.length === 0) {
    throw new OutilRefuseError(
      "Aucun contact n'a été trouvé — ni sur le web, ni au registre — dans cette conversation : appelle d'abord " +
        "« trouver_des_contacts » ou « entreprises_autour_de », puis reviens ici avec le nom de ceux que tu retiens.",
    );
  }

  const noms = (Array.isArray(demandes) ? demandes : demandes ? [demandes] : [])
    .map((n) => (n && typeof n === "object" ? String((n as { nom?: unknown }).nom ?? "") : String(n ?? "")))
    .map((n) => n.trim())
    .filter(Boolean);

  // Sans liste : tous ceux qui sont du lieu demandé. Un média d'ailleurs qui
  // consacre une page à la ville n'est pas « un journal de la ville ».
  if (noms.length === 0) {
    const duLieu = trouves.filter((c) => !c.horsDuLieu);
    if (duLieu.length === 0) {
      throw new OutilRefuseError(
        "Aucun des contacts trouvés n'est du lieu demandé : dis-le à la personne, et demande-lui si elle veut " +
          "quand même une piste pour ceux-là — en les nommant.",
      );
    }
    return duLieu.slice(0, PISTES_MAX);
  }

  const retenus: C[] = [];
  const inconnus: string[] = [];
  for (const nom of noms) {
    const c = contactDesigne(nom, trouves);
    if (!c) inconnus.push(nom);
    else if (!retenus.includes(c)) retenus.push(c);
  }
  if (inconnus.length > 0) {
    throw new OutilRefuseError(
      `${inconnus.map((n) => `« ${n} »`).join(", ")} ${inconnus.length > 1 ? "ne sont pas des contacts trouvés" : "n'est pas un contact trouvé"} ` +
        `par la recherche. Contacts trouvés : ${trouves.map((c) => c.nom).join(" ; ")}. Reprends l'appel avec ces noms-là, ` +
        "tels qu'ils sont écrits — tu ne peux pas ajouter un contact de mémoire.",
    );
  }
  if (retenus.length > PISTES_MAX) {
    throw new OutilRefuseError(`${retenus.length} pistes d'un coup : ${PISTES_MAX} au plus par appel.`);
  }
  return retenus;
}

const CREER_DES_PISTES: Outil = {
  nom: "creer_des_pistes",
  titre: "Créer des pistes",
  exige: "crm",
  // La messagerie aussi, depuis le 14/10/2026 : elle cherche sur le web et au registre.
  origines: ["atelier", "crm", "growth", "mail"],
  description:
    "LE BON OUTIL pour faire une PISTE du CRM de chaque contact trouvé par « trouver_des_contacts » ou de chaque " +
    "entreprise rendue par « entreprises_autour_de » (« ajoute-les au CRM », « crée une piste pour chacun »). UN " +
    "SEUL appel : tu donnes le NOM de chacun, tel que l'outil l'a rendu. Son adresse, son e-mail, son téléphone et " +
    "son site sont repris de ce qui a été lu — tu ne les recopies pas. La personne voit les pistes réunies sur une " +
    "carte et coche celles qu'elle veut créer.",
  parametres: {
    type: "object",
    properties: {
      contacts: {
        type: "array",
        items: { type: "string" },
        description:
          "Le nom de chaque contact ou entreprise retenu, tel que l'outil l'a rendu. Laisse de côté ceux " +
          "qui ne sont pas du lieu demandé. Sans liste, tous les contacts du lieu sont retenus.",
      },
    },
  },
  portee: () => "reversible",
  apercu: (p) => {
    const n = Array.isArray(p.contacts) ? p.contacts.length : 0;
    return n > 0 ? `Créer ${n} piste${n > 1 ? "s" : ""}` : "Créer une piste par contact trouvé";
  },

  eclater(p, _ctx, lu) {
    return contactsRetenus(p.contacts, candidatsDePistes(lu.contactsDuWeb?.() ?? [], lu.entreprisesDuRegistre?.() ?? [])).map((c) => ({
      outil: "creer_document",
      params: { type_document: "CRM Lead", valeurs: pisteDuContact(c) },
    }));
  },

  // Jamais exécuté : la boucle le remplace par ses gestes avant toute chose.
  async executer(): Promise<ResultatOutil> {
    throw new OutilRefuseError("Cet outil prépare des créations : il ne s'exécute pas lui-même.");
  },
};

enregistrerOutil(CREER_DES_PISTES);
