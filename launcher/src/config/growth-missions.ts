import { FileText, Handshake, MoonStar, UserPlus, type LucideIcon } from "lucide-react";
import { FENETRE_DEFAUT, PLAFOND_JOUR_DEFAUT, type AudienceCle } from "@/config/growth";
import type { Audience, Etape, Regles } from "@/lib/growth/types";

/**
 * Les missions de Growth Engine — ce que le module fait pour quelqu'un qui n'a
 * jamais touché à l'IA (26/10/2026).
 *
 * ── Pourquoi des missions, et pas un éditeur de séquences ───────────────────
 *
 * Demande de l'éditeur : « que n'importe qui qui n'a jamais utilisé l'IA puisse
 * l'utiliser ; puissant, pertinent, et qui fasse quelque chose de bien précis
 * que les autres services d'IA ne refont pas ». L'éditeur de séquences demandait
 * de choisir une audience, d'écrire quatre messages avec des `{{champs}}`, de
 * régler une fenêtre horaire et un plafond : un métier, pas un bouton.
 *
 * Growth fait désormais UNE chose, que ni la conversation, ni le copilote, ni
 * Autopilot ne font : **récupérer le chiffre d'affaires qui dort** — les devis
 * restés sans réponse, les clients qui ne commandent plus, les affaires qui ne
 * bougent plus — en relançant SEUL, au bon moment, en s'arrêtant dès qu'on
 * répond, et en disant combien cela a rapporté. Les autres assistants écrivent
 * un message quand on le leur demande ; celui-ci surveille, relance pendant des
 * semaines, et compte les euros.
 *
 * Une mission = une audience réglée d'avance, des messages déjà écrits (relus
 * comme un bon commercial les écrirait, sans IA ni crédit de rédaction), et une
 * façon de compter ce qu'elle a gagné. L'éditeur complet reste là, en « mode
 * expert ».
 *
 * ⚠️  Les messages n'inventent rien : ni remise, ni délai, ni chiffre. Le seul
 *     montant cité est celui du devis, lu dans l'ERP.
 */

export type MissionCle = "devis" | "clients" | "affaires" | "pistes";

export interface Mission {
  cle: MissionCle;
  /** Ce que la personne veut, dit comme elle le dirait. */
  titre: string;
  /** Une phrase : ce que Growth fait à sa place. */
  promesse: string;
  /** Le mot qui compte ce qu'on regarde : « devis », « clients »… */
  unite: { un: string; des: string };
  /** Ce qui compte comme une victoire, dit au client. */
  victoire: string;
  icone: LucideIcon;
  /** Dégradé de la tuile, écrit en entier pour Tailwind. */
  degrade: string;
  audience: Audience;
  etapes: Etape[];
  /** Le nom donné à la séquence créée — c'est ce que la liste affichera. */
  nomSequence: string;
}

export const REGLES_MISSION: Regles = {
  arretSiReponse: true,
  plafondJour: PLAFOND_JOUR_DEFAUT,
  fenetre: { ...FENETRE_DEFAUT },
  joursOuvres: true,
};

const SIGNATURE = "\n\nBien cordialement,";

export const MISSIONS: Mission[] = [
  {
    cle: "devis",
    titre: "Faire signer mes devis sans réponse",
    promesse: "Relance chaque devis resté sans réponse depuis une semaine, trois fois au plus, et s'arrête dès que le client répond ou signe.",
    unite: { un: "devis", des: "devis" },
    victoire: "devis signés après relance",
    icone: FileText,
    degrade: "bg-gradient-to-br from-emerald-500 to-teal-600",
    audience: { type: "erp_devis", joursSansActivite: 7 },
    nomSequence: "Relance des devis sans réponse",
    etapes: [
      {
        delaiJours: 0,
        objet: "Votre devis {{devis_numero}}",
        corps:
          "Bonjour {{prenom}},\n\nJe reviens vers vous au sujet du devis {{devis_numero}} du {{devis_date}}, d'un montant de {{devis_montant}}.\n\nAvez-vous pu le consulter ? Si une ligne mérite d'être ajustée ou si une question reste en suspens, je suis à votre disposition pour en parler." +
          SIGNATURE,
      },
      {
        delaiJours: 5,
        objet: "Re : votre devis {{devis_numero}}",
        corps:
          "Bonjour {{prenom}},\n\nJe me permets de vous relancer à propos du devis {{devis_numero}}. Pour vous faire gagner du temps, je vous propose un court échange de dix minutes : répondez-moi simplement avec le moment qui vous arrange, et je vous appelle." +
          SIGNATURE,
      },
      {
        delaiJours: 10,
        objet: "Dois-je classer le devis {{devis_numero}} ?",
        corps:
          "Bonjour {{prenom}},\n\nSans nouvelles de votre part, je suppose que le projet a été reporté ou confié à quelqu'un d'autre : c'est tout à fait possible.\n\nPour tenir mon suivi à jour, souhaitez-vous que je garde ce devis, que je le revoie avec vous, ou que je le classe ? Un mot suffit." +
          SIGNATURE,
      },
    ],
  },
  {
    cle: "clients",
    titre: "Faire revenir mes anciens clients",
    promesse: "Reprend contact avec les clients qui n'ont rien commandé depuis six mois, deux fois au plus, et s'arrête dès qu'ils répondent ou recommandent.",
    unite: { un: "client", des: "clients" },
    victoire: "clients revenus commander",
    icone: MoonStar,
    degrade: "bg-gradient-to-br from-violet-500 to-indigo-600",
    audience: { type: "erp_clients_dormants", moisSansCommande: 6 },
    nomSequence: "Retour des anciens clients",
    etapes: [
      {
        delaiJours: 0,
        objet: "Des nouvelles de {{client}}",
        corps:
          "Bonjour,\n\nVotre dernière commande chez nous remonte au {{derniere_commande}}. Je voulais simplement prendre de vos nouvelles et savoir si vous avez des projets à venir pour lesquels nous pourrions vous être utiles.\n\nIl suffit de me répondre : je reviens vers vous rapidement." +
          SIGNATURE,
      },
      {
        delaiJours: 14,
        objet: "Un projet en vue ?",
        corps:
          "Bonjour,\n\nJe reviens vers vous une dernière fois : si un besoin se présente dans les prochains mois, même petit, nous serons heureux de vous accompagner de nouveau.\n\nUne réponse, même courte, me permettra de vous recontacter au bon moment." +
          SIGNATURE,
      },
    ],
  },
  {
    cle: "affaires",
    titre: "Débloquer mes affaires qui n'avancent plus",
    promesse: "Relance les affaires restées au même stade depuis deux semaines, deux fois au plus, et s'arrête dès qu'elles bougent ou qu'on répond.",
    unite: { un: "affaire", des: "affaires" },
    victoire: "affaires gagnées après relance",
    icone: Handshake,
    degrade: "bg-gradient-to-br from-sky-500 to-blue-600",
    audience: { type: "crm_affaires", joursSansActivite: 14 },
    nomSequence: "Relance des affaires immobiles",
    etapes: [
      {
        delaiJours: 0,
        objet: "Où en est votre projet ?",
        corps:
          "Bonjour {{prenom}},\n\nNous avions échangé au sujet de votre projet, et je voulais savoir où vous en étiez. Y a-t-il une information ou un document qui vous aiderait à avancer ?\n\nJe reste à votre disposition." +
          SIGNATURE,
      },
      {
        delaiJours: 7,
        objet: "Re : votre projet",
        corps:
          "Bonjour {{prenom}},\n\nJe me permets de vous relancer. Si le moment n'est pas le bon, dites-le-moi simplement : je reviendrai vers vous plus tard, sans insister." +
          SIGNATURE,
      },
    ],
  },
  {
    cle: "pistes",
    titre: "Ne laisser aucune nouvelle piste sans réponse",
    promesse: "Écrit aux nouvelles pistes du mois que personne n'a encore contactées, deux fois au plus, et s'arrête dès qu'elles répondent ou sont qualifiées.",
    unite: { un: "piste", des: "pistes" },
    victoire: "pistes qualifiées après prise de contact",
    icone: UserPlus,
    degrade: "bg-gradient-to-br from-amber-500 to-orange-600",
    audience: { type: "crm_pistes", statuts: ["New"], joursMax: 30 },
    nomSequence: "Prise de contact des nouvelles pistes",
    etapes: [
      {
        delaiJours: 0,
        objet: "Suite à votre demande",
        corps:
          "Bonjour {{prenom}},\n\nMerci pour votre intérêt. Pour bien comprendre votre besoin, pourriez-vous me dire en quelques mots ce que vous cherchez, et pour quand ?\n\nJe vous réponds rapidement." +
          SIGNATURE,
      },
      {
        delaiJours: 4,
        objet: "Re : suite à votre demande",
        corps:
          "Bonjour {{prenom}},\n\nJe reviens vers vous au cas où mon premier message vous aurait échappé. Si vous préférez en parler de vive voix, répondez-moi avec un créneau et je vous appelle." +
          SIGNATURE,
      },
    ],
  },
];

export function missionParCle(cle: string): Mission | undefined {
  return MISSIONS.find((m) => m.cle === cle);
}

/** La mission qui lit cette audience. */
export function missionDeType(type: AudienceCle): Mission | undefined {
  return MISSIONS.find((m) => m.audience.type === type);
}

/**
 * Le repère posé dans l'objectif d'une séquence créée par une mission : c'est
 * ainsi qu'on la retrouve, sans colonne de plus en base.
 */
export const REPERE_MISSION = "mission:";

export function repereDeMission(cle: MissionCle): string {
  return `${REPERE_MISSION}${cle}`;
}

export function missionDeObjectif(objectif: string): MissionCle | null {
  if (!objectif.startsWith(REPERE_MISSION)) return null;
  const cle = objectif.slice(REPERE_MISSION.length).trim();
  return missionParCle(cle)?.cle ?? null;
}
