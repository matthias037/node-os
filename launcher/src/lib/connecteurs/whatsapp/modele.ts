import { evenementParId, type EvenementId } from "@/config/connecteurs";
import type { AnnonceWhatsApp } from "@/lib/connecteurs/messages";

/**
 * Ce que NØDE OS écrit sur WhatsApp : UN modèle de message, et quelques réponses.
 *
 * ── Pourquoi un « modèle » ──────────────────────────────────────────────────
 *
 * WhatsApp ne laisse pas une entreprise écrire ce qu'elle veut à qui elle veut.
 * Deux cas seulement :
 *
 *   • la personne vient de nous écrire : pendant vingt-quatre heures, on peut
 *     lui RÉPONDRE librement (l'accueil, la confirmation d'un « STOP ») ;
 *   • sinon, le message doit suivre un MODÈLE déclaré chez Meta et relu par
 *     eux : un texte fixe, avec des emplacements. C'est le cas de toutes nos
 *     notifications — elles partent quand il se passe quelque chose, pas quand
 *     la personne nous écrit.
 *
 * ── Un seul modèle pour six événements ──────────────────────────────────────
 *
 * Chaque modèle passe en relecture chez Meta, et peut être refusé ou reclassé.
 * Un seul, à trois emplacements, sert donc toutes les notifications : le nom
 * de l'entreprise, ce qui s'est produit, le lien.
 *
 * ⚠️  CE TEXTE EST CELUI QUE META A RELU. Le modifier ici ne change rien à ce
 *     qui part — c'est Meta qui compose le message, à partir de SA copie — sauf
 *     si le modèle est déclaré de nouveau (`./ops/whatsapp.sh modele`), sous un
 *     autre nom (`WHATSAPP_MODELE`).
 *
 * ── Les règles de Meta que ce texte respecte (relevées le 08/10/2026) ───────
 *
 *   • une notification de catégorie « utility » ne vend rien, et répond à une
 *     demande de la personne — ici, son inscription ;
 *   • un emplacement ne peut être ni le premier ni le dernier mot du corps ;
 *   • le corps ne dépasse pas 1 024 caractères, le pied 60 ;
 *   • chaque emplacement nommé porte un exemple, que le relecteur lit.
 *
 * ⚠️  PUR : aucune dépendance serveur.
 */

export const MODELE = {
  langue: "fr",
  categorie: "utility",
  corps:
    "Bonjour, voici du nouveau pour {{espace}} : {{resume}}\n\nÀ voir dans NØDE OS : {{lien}}\n\nCe message est automatique.",
  pied: "Répondez STOP pour ne plus recevoir ces messages.",
  exemples: {
    espace: "Dupont SARL",
    resume: "🎉 Affaire gagnée — Martin Bâtiment · 12 400,00 €",
    lien: "https://dupont.node-os.fr/crm/affaires/CRM-DEAL-2026-00012",
  },
} as const;

/** Les emplacements du modèle, dans l'ordre où le corps les cite. */
export const EMPLACEMENTS = ["espace", "resume", "lien"] as const satisfies readonly (keyof AnnonceWhatsApp)[];

/** Ce qu'on envoie à Meta pour DÉCLARER le modèle (une fois, par l'exploitant). */
export function definitionDuModele(nom: string) {
  return {
    name: nom,
    language: MODELE.langue,
    category: MODELE.categorie,
    parameter_format: "named",
    components: [
      {
        type: "body",
        text: MODELE.corps,
        example: {
          body_text_named_params: EMPLACEMENTS.map((e) => ({ param_name: e, example: MODELE.exemples[e] })),
        },
      },
      { type: "footer", text: MODELE.pied },
    ],
  };
}

/** Ce qu'on envoie à Meta pour faire partir UN message par le modèle. */
export function composantsDuModele(annonce: AnnonceWhatsApp) {
  return [
    {
      type: "body",
      parameters: EMPLACEMENTS.map((e) => ({ type: "text", parameter_name: e, text: annonce[e] })),
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Les réponses
// ─────────────────────────────────────────────────────────────────────────────
//
// Du texte libre, envoyé en RÉPONSE à la personne — donc dans les vingt-quatre
// heures qui suivent son message. Aucune n'est une notification.

/** Le nom d'une entreprise, dans un texte libre : ni mise en forme, ni lien, ni retour à la ligne. */
const nomSur = (espace: string) =>
  espace
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[./:]/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 60) || "votre entreprise";

export const REPONSES = {
  /** La personne vient d'envoyer un code valable : c'est aussi la preuve que le canal fonctionne. */
  accueil(espace: string, evenements: readonly EvenementId[]): string {
    const suivis = evenements.map((id) => evenementParId(id)?.libelle.toLowerCase()).filter(Boolean);
    const quoi = suivis.length > 0 ? ` : ${suivis.join(", ")}` : "";
    return `✅ C'est noté. Vous recevrez ici les notifications NØDE OS de ${nomSur(espace)}${quoi}.\n\nPour arrêter, répondez STOP.`;
  },
  arret: "C'est noté : vous ne recevrez plus de notifications NØDE OS sur ce numéro.\n\nPour les retrouver, demandez une nouvelle invitation.",
  /** « STOP » venu de quelqu'un que nous ne prévenons de rien. */
  rienAArreter: "Vous ne recevez aucune notification NØDE OS sur ce numéro : il n'y a rien à arrêter.",
  codeInconnu:
    "Ce code n'est pas, ou plus, valable : il ne sert qu'une fois, pendant quinze minutes.\n\nDemandez une nouvelle invitation depuis NØDE OS (Connecteurs, puis « Les salons de l'équipe »).",
  plein: (espace: string): string =>
    `${nomSur(espace)} a déjà autant de canaux que son espace en accepte : il faut en supprimer un dans NØDE OS avant d'en ajouter.`,
  autre: "Ce numéro envoie seulement des notifications NØDE OS : personne n'y lit les messages.\n\nPour ne plus rien recevoir, répondez STOP.",
} as const;
