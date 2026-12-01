import type { EvenementId } from "@/config/connecteurs";
import { aCouper } from "@/lib/connecteurs/verdict";
import { codesDans, estUnArret } from "@/lib/connecteurs/whatsapp/codes";
import type { Destinataire } from "@/lib/connecteurs/whatsapp/identite";
import { REPONSES } from "@/lib/connecteurs/whatsapp/modele";
import type { EtatDeRemise, EtatRecu, MessageRecu } from "@/lib/connecteurs/whatsapp/notification";
import { jugerErreur, type VerdictWhatsApp } from "@/lib/connecteurs/whatsapp/verdict";

/**
 * Ce qu'on fait de ce que WhatsApp nous envoie.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * TROIS MESSAGES POSSIBLES, ET CE QUE CHACUN PROUVE
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   • un CODE d'invitation — la personne s'inscrit. C'est le seul chemin par
 *     lequel un canal WhatsApp naît : le numéro est celui que WhatsApp nous
 *     donne, pas un champ que quelqu'un a rempli ;
 *   • « STOP » — elle se désinscrit, de TOUTES les entreprises qui la
 *     prévenaient. On ne lui demande pas de préciser laquelle : elle parle à un
 *     numéro, et ne veut plus qu'il lui écrive ;
 *   • n'importe quoi d'autre — personne ne lit ce numéro, et on le lui dit.
 *
 * ── La réponse d'abord, le canal ensuite ────────────────────────────────────
 *
 * ⚠️  C'est la règle de tout l'écran des connecteurs : un canal n'existe que s'il
 *     a REÇU un message. Ici, ce message est notre réponse d'accueil. Si
 *     WhatsApp la refuse — jeton expiré, compte suspendu —, RIEN n'est créé :
 *     l'invitation reste valable, et l'écran du Dirigeant dit pourquoi.
 *
 * ── Ce que répondre coûte ───────────────────────────────────────────────────
 *
 * Le numéro est public : n'importe qui peut lui écrire, mille fois. Chaque
 * réponse hors accueil passe donc sous deux freins — par personne, et pour
 * tout le monde. Un « STOP » est toujours APPLIQUÉ ; c'est seulement sa
 * confirmation qui peut être retenue.
 *
 * ⚠️  Ce module ne connaît ni PostgreSQL ni le réseau : il reçoit de quoi lire,
 *     écrire et répondre. C'est ce qui permet de rejouer une inscription entière
 *     dans un test.
 */

export type Frein =
  /** Les codes essayés par un même téléphone. */
  | "code"
  /** Les réponses faites à un même téléphone. */
  | "reponse"
  /** Les réponses faites à tous, sur une journée. */
  | "reponses";

export type Examen = { ok: true; evenements: EvenementId[] } | { ok: false; motif: "expiree" | "plein" };
export type Acceptation = { ok: true; canal: { id: string } } | { ok: false; motif: "expiree" | "plein" };

export interface MoyensDeReception {
  /** WhatsApp est-il ouvert à cette entreprise ? */
  ouvertA(tenantId: string): boolean;
  /** Le nom de l'entreprise, ou `null` si elle n'est pas prête. */
  nomDe(tenantId: string): Promise<string | null>;

  empreintesDuDestinataire(d: Destinataire): string[];
  empreinteDuCode(code: string): string;

  invitationParCode(empreintes: readonly string[]): Promise<{ id: string; tenantId: string } | null>;
  examiner(tenantId: string, id: string, empreintes: readonly string[]): Promise<Examen>;
  accepter(tenantId: string, id: string, d: Destinataire, empreintes: readonly string[], detail: string): Promise<Acceptation>;
  noterRefus(tenantId: string, id: string, detail: string): Promise<void>;

  canauxDe(empreintes: readonly string[]): Promise<Array<{ tenantId: string; canalId: string }>>;
  couper(tenantId: string, canalId: string, motif: string): Promise<boolean>;

  /** Un texte libre, en réponse à la personne. */
  repondre(a: Destinataire, texte: string): Promise<VerdictWhatsApp>;
  journaliser(tenantId: string, m: { canalId: string | null; wamid: string; nature: "reponse" }): Promise<void>;
  /** Vrai tant que le frein laisse passer. */
  frein(nom: Frein, cle: string): Promise<boolean>;

  messageParWamid(wamid: string): Promise<{ id: string; tenantId: string } | null>;
  noterEtat(
    tenantId: string,
    id: string,
    e: { etat: EtatDeRemise; erreur: string | null; categorie: string | null; facturable: boolean | null },
  ): Promise<{ canalId: string | null; dernier: boolean } | null>;
  noterRemise(tenantId: string, canalId: string, detail: string): Promise<void>;
  /** Un refus qui tient à CE téléphone : compté contre le canal. */
  noterEchec(tenantId: string, canalId: string, detail: string): Promise<{ echecsDeSuite: number; dernierSuccesLe: Date | null; creeLe: Date } | null>;
  /** Un refus qui tient à NOTRE compte : dit sur l'écran, sans rien compter. */
  signaler(tenantId: string, canalId: string, detail: string): Promise<void>;
}

/** Ce que porte un canal coupé par la personne elle-même. */
export const MOTIF_ARRET =
  "La personne a répondu STOP sur WhatsApp : elle ne reçoit plus rien. Pour la prévenir de nouveau, il lui faut une nouvelle invitation.";

export type Issue =
  | "inscrit"
  | "arret"
  | "rien_a_arreter"
  | "code_refuse"
  | "plein"
  | "reponse_refusee"
  | "autre"
  /** Rien n'est fait ni répondu : un frein a retenu, ou l'expéditeur n'est pas lisible. */
  | "ignore";

/** Répond, si les deux freins le permettent. Ne lève jamais : une réponse qui ne part pas n'est pas une panne de réception. */
async function repondreSousFrein(m: MoyensDeReception, a: Destinataire, cle: string, texte: string): Promise<void> {
  if (!(await m.frein("reponse", cle)) || !(await m.frein("reponses", "tous"))) return;
  const verdict = await m.repondre(a, texte);
  if (!verdict.succes) console.error(`[whatsapp] réponse non partie — ${verdict.cause ?? verdict.detail}`);
}

/** Un message qu'une personne nous a écrit. */
export async function traiterMessage(recu: MessageRecu, m: MoyensDeReception): Promise<Issue> {
  const empreintes = m.empreintesDuDestinataire(recu.de);
  if (empreintes.length === 0) return "ignore";
  const cle = empreintes[0];
  const texte = recu.texte ?? "";

  // ── « STOP » ──────────────────────────────────────────────────────────────
  if (texte && estUnArret(texte)) {
    const canaux = await m.canauxDe(empreintes);
    let coupes = 0;
    for (const c of canaux) {
      if (await m.couper(c.tenantId, c.canalId, MOTIF_ARRET)) coupes++;
    }
    await repondreSousFrein(m, recu.de, cle, coupes > 0 ? REPONSES.arret : REPONSES.rienAArreter);
    return coupes > 0 ? "arret" : "rien_a_arreter";
  }

  // ── Un code ───────────────────────────────────────────────────────────────
  const codes = texte ? codesDans(texte) : [];
  if (codes.length > 0) {
    // ⚠️  Le frein AVANT la recherche : c'est lui qui borne le nombre de codes
    //     qu'un même téléphone peut essayer. Passé la limite, rien n'est cherché
    //     ni répondu — pas même « code inconnu », qui serait un oracle.
    if (!(await m.frein("code", cle))) return "ignore";

    const invitation = await m.invitationParCode(codes.map((c) => m.empreinteDuCode(c)));
    if (!invitation || !m.ouvertA(invitation.tenantId)) {
      await repondreSousFrein(m, recu.de, cle, REPONSES.codeInconnu);
      return "code_refuse";
    }
    const { tenantId, id } = invitation;

    const nom = await m.nomDe(tenantId);
    const examen = nom === null ? null : await m.examiner(tenantId, id, empreintes);
    if (nom === null || !examen || !examen.ok) {
      if (nom !== null && examen && !examen.ok && examen.motif === "plein") {
        await m.noterRefus(tenantId, id, "Votre espace a déjà tous ses canaux : supprimez-en un, puis créez une nouvelle invitation.");
        await repondreSousFrein(m, recu.de, cle, REPONSES.plein(nom));
        return "plein";
      }
      await repondreSousFrein(m, recu.de, cle, REPONSES.codeInconnu);
      return "code_refuse";
    }

    // ── La réponse d'abord : rien n'est créé si elle ne part pas ─────────────
    const accueil = await m.repondre(recu.de, REPONSES.accueil(nom, examen.evenements));
    if (!accueil.succes) {
      console.error(`[whatsapp] accueil non parti — ${accueil.cause ?? accueil.detail}`);
      await m.noterRefus(tenantId, id, `Le message de la personne est bien arrivé, mais notre réponse n'est pas partie : rien n'est branché. ${accueil.detail}`);
      return "reponse_refusee";
    }

    const acceptation = await m.accepter(
      tenantId,
      id,
      recu.de,
      empreintes,
      "La personne s'est inscrite depuis son téléphone ; WhatsApp a accepté notre réponse.",
    );
    if (!acceptation.ok) {
      // L'invitation a changé entre l'examen et l'inscription (annulée, ou la
      // dernière place prise) : l'accueil est déjà parti, on le dément.
      await m.repondre(recu.de, acceptation.motif === "plein" ? REPONSES.plein(nom) : REPONSES.codeInconnu);
      return acceptation.motif === "plein" ? "plein" : "code_refuse";
    }

    if (accueil.wamid) {
      try {
        await m.journaliser(tenantId, { canalId: acceptation.canal.id, wamid: accueil.wamid, nature: "reponse" });
      } catch (err) {
        // Le canal existe et le message est parti : seul son état de remise ne
        // sera pas rattaché. Ce n'est pas une raison de défaire l'inscription.
        console.error("[whatsapp] accueil non inscrit au journal", err instanceof Error ? err.name : err);
      }
    }
    return "inscrit";
  }

  // ── Tout le reste ─────────────────────────────────────────────────────────
  await repondreSousFrein(m, recu.de, cle, REPONSES.autre);
  return "autre";
}

/** L'état de remise d'un message que nous avons envoyé. */
export async function traiterEtat(e: EtatRecu, m: MoyensDeReception, maintenant: Date): Promise<"note" | "inconnu" | "sans_effet"> {
  const message = await m.messageParWamid(e.wamid);
  // Une réponse faite à un inconnu, ou un message plus vieux que le journal.
  if (!message) return "inconnu";
  const { tenantId } = message;

  const refus = e.etat === "echec" ? jugerErreur(e.codeErreur) : null;
  const note = await m.noterEtat(tenantId, message.id, {
    etat: e.etat,
    erreur: refus ? (refus.cause ?? refus.detail) : null,
    categorie: e.categorie,
    facturable: e.facturable,
  });
  // Un doublon, ou un état arrivé après un plus avancé : rien ne change.
  if (!note) return "sans_effet";
  if (!note.canalId) return "note";

  if (e.etat === "remis") {
    // ⚠️  Seul le message le PLUS RÉCENT du canal change ce que l'écran en dit :
    //     la remise tardive d'un message d'hier ne doit pas recouvrir le refus
    //     de celui de ce matin.
    if (note.dernier) await m.noterRemise(tenantId, note.canalId, "Remis sur le téléphone.");
    return "note";
  }

  if (refus) {
    if (refus.origine === "destinataire") {
      const sante = await m.noterEchec(tenantId, note.canalId, refus.detail);
      if (sante && aCouper({ ...sante, maintenant })) {
        await m.couper(
          tenantId,
          note.canalId,
          `Plus aucun message remis depuis trois jours. Dernier refus : ${refus.detail} Pour prévenir de nouveau cette personne, il lui faut une nouvelle invitation.`,
        );
      }
    } else {
      // Notre compte, ou Meta : cela se lit dans NOS journaux, et ne pèse pas sur le canal.
      console.error(`[whatsapp] message refusé après coup — ${refus.cause ?? `code ${refus.code}`}`);
      if (note.dernier) await m.signaler(tenantId, note.canalId, refus.detail);
    }
  }
  return "note";
}
