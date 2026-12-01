import "server-only";

import { FrappeWriteError, callMethodOnTarget, deleteDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { assurerEcritureMessages } from "@/lib/mail/droit-ecriture";
import { PREFIXE_EN_COURS, RefusDefinitif, type FrappeDeLaReleve, type MessageACopier } from "@/lib/mail/releve";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Ce que la relève d'une boîte Microsoft 365 écrit chez Frappe.
 *
 * Tout passe par le compte de service du site, comme le reste de la messagerie
 * (`lib/mail/messages.ts` dit pourquoi) : c'est notre registre des boîtes, et
 * lui seul, qui décide ensuite de qui lit quoi.
 *
 * ── Ce qui a été MESURÉ sur un vrai Frappe, et qui dicte ce fichier ─────────
 *
 * Le 08/10/2026, en se mettant à la place du compte de service :
 *
 *   • il peut CRÉER et RETIRER un message, pas le MODIFIER — sauf par le rôle
 *     dédié que `assurerEcritureMessages` lui donne : d'où l'appel avant
 *     `finir` ;
 *   • la date d'un message s'écrit à l'heure du SITE, « AAAA-MM-JJ HH:MM:SS » :
 *     une date avec fuseau est refusée par la base ;
 *   • une SEULE adresse mal formée en copie, ou un expéditeur qui n'est pas
 *     une adresse, fait refuser le message entier — elles sont donc écartées
 *     en amont (`lib/microsoft365/reception.ts`) ;
 *   • Frappe nettoie lui-même le HTML qu'on lui confie (un `<script>` y arrive
 *     désarmé), et crée la fiche de contact d'un correspondant inconnu — comme
 *     il le fait pour une boîte relevée en IMAP ;
 *   • un fichier se dépose par son contenu en base64, attaché au message ; un
 *     PDF mal formé fait LEVER une erreur à Frappe (500), à chaque essai.
 *
 * ── Un refus n'est pas une panne ────────────────────────────────────────────
 *
 * ⚠️  C'est la distinction dont dépend toute la relève (`releve.ts`) : un refus
 *     définitif laisse passer la suite, une panne arrête la passe. Un 4xx de
 *     validation est un refus. Un 5xx ne dit rien — Frappe lève la même erreur
 *     pour « je suis en panne » et pour « ce contenu me fait tomber » : on lui
 *     pose alors une question simple. S'il y répond, c'est le contenu.
 */

interface LigneMessage {
  name: string;
  message_id: string | null;
  reference_doctype?: string | null;
  reference_name?: string | null;
}

/** Frappe répond-il encore ? Une question qui ne coûte rien et ne lit rien d'un client. */
async function repond(target: FrappeTarget): Promise<boolean> {
  try {
    await listDocsOnTarget<{ name: string }>(target, "Email Account", { fields: ["name"], limit: 1 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Ce refus est-il définitif — le même contenu serait-il refusé de même dans
 * cinq minutes ?
 *
 * ⚠️  401 et 403 ne sont JAMAIS « définitifs pour ce message » : ce sont NOS
 *     droits qui manquent, et tous les messages suivants seraient refusés de
 *     même. La passe doit s'arrêter et le dire, pas semer des fiches de renvoi.
 *
 * @param delaiCompte un délai dépassé vaut-il un refus ? Oui pour un fichier
 *                    (il ne passera pas davantage la prochaine fois) ; non pour
 *                    un message — Frappe a pu l'enregistrer après notre abandon,
 *                    et la passe suivante le reconnaîtra.
 */
async function definitif(target: FrappeTarget, err: unknown, delaiCompte: boolean): Promise<boolean> {
  if (!(err instanceof FrappeWriteError)) return false;
  if (err.status === 401 || err.status === 403) return false;
  if (err.status >= 400 && err.status < 500 && err.status !== 404 && err.status !== 429) return true;
  if (err.status >= 500 || (err.status === 0 && delaiCompte)) return repond(target);
  return false;
}

export function frappeDeLaReleve(target: FrappeTarget, compte: string): FrappeDeLaReleve {
  /**
   * Les messages qui répondent à des filtres — demandés par le CORPS de la
   * requête, jamais par son adresse.
   *
   * ⚠️  Ces filtres portent des identifiants de message, écrits par un INCONNU,
   *     et jusqu'à cinquante à la fois. Dans une adresse, ils dépasseraient ce
   *     que le serveur de Frappe accepte d'une ligne de requête (4 094 octets) :
   *     il répondrait 400, à chaque passe, pour ce message-là — et toute la
   *     boîte attendrait derrière lui. Un corps n'a pas cette limite.
   */
  const chercher = <T>(fields: string[], filters: unknown[], limite: number) =>
    callMethodOnTarget<T[]>(target, "frappe.client.get_list", { doctype: "Communication", fields, filters, limit_page_length: limite });

  const inserer = async (doc: Record<string, unknown>): Promise<string> => {
    // Par la méthode plutôt que par la ressource : elle a droit au délai long.
    // Nettoyer un long message, ou écrire un fichier de dix mégaoctets, prend
    // plus que les dix secondes d'un appel ordinaire.
    const cree = await callMethodOnTarget<{ name?: string } | null>(target, "frappe.client.insert", { doc }, { attendTiers: true });
    const nom = cree?.name ?? "";
    if (!nom) throw new FrappeWriteError("Frappe n'a pas rendu le nom du document créé.", 0, true);
    return nom;
  };

  const valeurs = (m: MessageACopier): Record<string, unknown> => ({
    doctype: "Communication",
    communication_type: "Communication",
    communication_medium: "Email",
    sent_or_received: "Received",
    subject: m.objet,
    content: m.html ?? "",
    ...(m.texte !== null ? { text_content: m.texte } : {}),
    sender: m.expediteur,
    ...(m.expediteurNom ? { sender_full_name: m.expediteurNom } : {}),
    recipients: m.destinataires.join(", "),
    ...(m.copies.length > 0 ? { cc: m.copies.join(", ") } : {}),
    // C'est ce rattachement qui fait figurer le message dans nos listes — et
    // qui décide de qui le lit (`lib/mail/visibilite.ts`).
    email_account: compte,
    message_id: m.identifiant,
    // ⚠️  À l'heure du SITE, sans fuseau : c'est ce que Frappe attend, et ce
    //     qu'il compare aux autres messages (`lib/pointage/horloge.ts`).
    communication_date: horodatageFrappe(new Date(m.recuLe)),
    ...(m.parent
      ? {
          in_reply_to: m.parent.nom,
          // La réponse d'un client à un devis va SUR le devis : c'est le
          // rattachement que Frappe fait lui-même pour une boîte relevée en IMAP.
          ...(m.parent.doctype && m.parent.document ? { reference_doctype: m.parent.doctype, reference_name: m.parent.document } : {}),
        }
      : {}),
    has_attachment: 0,
  });

  return {
    etat: async (identifiant) => {
      const provisoire = `${PREFIXE_EN_COURS}${identifiant}`;
      const lignes = await chercher<LigneMessage>(
        ["name", "message_id"],
        // ⚠️  Dans CETTE boîte : le même message, reçu par deux personnes, est
        //     copié dans chacune de leurs boîtes — comme il l'est dans Outlook.
        [
          ["email_account", "=", compte],
          ["message_id", "in", [identifiant, provisoire]],
        ],
        20,
      );
      return {
        copie: lignes.some((l) => l.message_id === identifiant),
        enCours: lignes.filter((l) => l.message_id === provisoire).map((l) => l.name),
      };
    },

    connus: async (identifiants) => {
      if (identifiants.length === 0) return new Set();
      const lignes = await chercher<Pick<LigneMessage, "message_id">>(
        ["message_id"],
        // Dans CETTE boîte, comme `etat` — et les seuls identifiants DÉFINITIFS :
        // une copie restée en chemin n'est pas « connue », elle est à refaire.
        [
          ["email_account", "=", compte],
          ["message_id", "in", [...identifiants]],
        ],
        identifiants.length * 2 + 10,
      );
      return new Set(lignes.map((l) => l.message_id).filter((id): id is string => typeof id === "string"));
    },

    parent: async (identifiants) => {
      if (identifiants.length === 0) return null;
      const lignes = await chercher<LigneMessage>(
        ["name", "message_id", "reference_doctype", "reference_name"],
        [
          ["communication_medium", "=", "Email"],
          ["message_id", "in", [...identifiants]],
        ],
        20,
      );
      // Dans l'ordre DONNÉ : celui que nomme `In-Reply-To` d'abord.
      for (const id of identifiants) {
        const l = lignes.find((x) => x.message_id === id);
        if (l) return { nom: l.name, doctype: l.reference_doctype ?? null, document: l.reference_name ?? null };
      }
      return null;
    },

    creer: async (m) => {
      try {
        return await inserer(valeurs(m));
      } catch (err) {
        if (await definitif(target, err, false)) throw new RefusDefinitif();
        throw err;
      }
    },

    joindre: async (message, piece) => {
      try {
        await inserer({
          doctype: "File",
          file_name: piece.nom,
          // Privé : servi par NOTRE route, qui vérifie que la personne relève
          // la boîte du message (`lib/mail/piece-jointe.ts`).
          is_private: 1,
          attached_to_doctype: "Communication",
          attached_to_name: message,
          folder: "Home/Attachments",
          // En base64 de bout en bout : Frappe le décode en écrivant le fichier.
          content: piece.contenu,
          decode: 1,
        });
        return "jointe";
      } catch (err) {
        if (await definitif(target, err, true)) return "refusee";
        throw err;
      }
    },

    finir: async (message, v) => {
      // Frappe ne laisse personne modifier un message au niveau 0 d'origine :
      // le rôle du compte de service est posé une fois par site, puis mémorisé.
      await assurerEcritureMessages(target);
      try {
        await callMethodOnTarget(
          target,
          "frappe.client.set_value",
          {
            doctype: "Communication",
            name: message,
            fieldname: {
              message_id: v.identifiant,
              has_attachment: v.pieces > 0 ? 1 : 0,
              content: v.html ?? "",
              ...(v.texte !== null ? { text_content: v.texte } : {}),
            },
          },
          { attendTiers: true },
        );
      } catch (err) {
        if (await definitif(target, err, false)) throw new RefusDefinitif();
        throw err;
      }
    },

    retirer: (message) => deleteDocOnTarget(target, "Communication", message),
  };
}
