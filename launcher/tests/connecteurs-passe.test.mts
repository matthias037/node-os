import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import type { EvenementId, GenreCanal } from "@/config/connecteurs";
import type { PlanId } from "@/config/plans";
import { EnvoiImpossible, type ReponseEnvoi } from "@/lib/connecteurs/envoi";
import type { AnnonceWhatsApp } from "@/lib/connecteurs/messages";
import { essayer, essayerWhatsApp, executerPasse, type CanalDePasse, type EnvoyerWhatsApp, type Moyens, type Registre } from "@/lib/connecteurs/passe";
import { amorcer, detecter, LOT, PLANCHER, type Lire } from "@/lib/connecteurs/releve";
import { jugerErreur, jugerLimite, type VerdictWhatsApp } from "@/lib/connecteurs/whatsapp/verdict";

/**
 * Une passe entière, rejouée de bout en bout : Frappe, la base et le réseau
 * sont des doubles de poche, la logique est la vraie.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'écran précédent affichait « Branché » sur un canal Slack vers lequel rien
 * n'écrivait jamais. Ce que ces tests tiennent, c'est l'inverse, et dans les
 * deux sens : ce qui doit partir part — une fois, vers le bon canal — et ce qui
 * ne doit pas partir ne part pas. Les défauts possibles sont tous silencieux :
 * une facture annoncée deux fois, un canal neuf qui reçoit six mois
 * d'historique, une panne de dix minutes qui fait perdre une vente, un salon
 * inondé par une reprise de données.
 */

// ── L'heure : celle de Paris, comme sur nos sites ───────────────────────────
/** L'instant réel d'une heure murale du 6 octobre 2026 (heure d'été : UTC+2). */
const A = (hhmm: string, jour = "2026-10-06") => new Date(`${jour}T${hhmm}:00+02:00`);
/** La même heure, telle que Frappe l'écrit dans ses documents : à l'heure du site. */
const F = (hhmm: string, jour = "2026-10-06") => `${jour} ${hhmm}:00.000000`;
/**
 * La même heure, telle que le CRM l'écrit dans son journal des statuts : en
 * temps universel, DEUX HEURES plus tôt l'été. Mesuré sur le bac à sable le
 * 06/10/2026 — c'est l'écart qui aurait rendu toute affaire gagnée invisible.
 */
const U = (hhmm: string, jour = "2026-10-06") => A(hhmm, jour).toISOString().replace("T", " ").replace("Z", "000");

// ── Un Frappe de poche ──────────────────────────────────────────────────────
type Ligne = Record<string, unknown>;

function convient(ligne: Ligne, filtres: unknown[][]): boolean {
  return filtres.every(([champ, op, valeur]) => {
    const v = ligne[champ as string];
    switch (op) {
      case "=":
        return v === valeur;
      case ">=":
        // Une valeur vide n'est supérieure à rien — comme en base.
        return v !== null && v !== undefined && String(v) >= String(valeur);
      case "in":
        return (valeur as unknown[]).includes(v);
      default:
        throw new Error(`opérateur non simulé : ${String(op)}`);
    }
  });
}

function frappe(tables: Record<string, Ligne[]> = {}) {
  const lectures: Array<{ doctype: string; filters: unknown[][]; parent?: string }> = [];
  let enPanne: string | null = null;
  const lire: Lire = async <T,>(
    doctype: string,
    params: { fields: string[]; filters?: unknown; limit?: number; orderBy?: string; offset?: number; parent?: string },
  ) => {
    const filtres = (params.filters ?? []) as unknown[][];
    lectures.push({ doctype, filters: filtres, parent: params.parent });
    if (enPanne === doctype || enPanne === "*") throw Object.assign(new Error("Frappe 502"), { status: 502 });
    let lignes = (tables[doctype] ?? []).filter((l) => convient(l, filtres));
    if (params.orderBy) {
      // « creation asc, name asc » : plusieurs critères, comme Frappe les accepte.
      const criteres = params.orderBy.split(",").map((c) => c.trim().split(" "));
      lignes = [...lignes].sort((a, b) => {
        for (const [champ, sens] of criteres) {
          const ordre = String(a[champ]).localeCompare(String(b[champ])) * (sens === "desc" ? -1 : 1);
          if (ordre !== 0) return ordre;
        }
        return 0;
      });
    }
    const debut = params.offset ?? 0;
    return lignes.slice(debut, debut + (params.limit ?? 100)).map((l) => Object.fromEntries(params.fields.map((c) => [c, l[c]]))) as T[];
  };
  return {
    lire,
    lectures,
    tables,
    ajouter: (doctype: string, ligne: Ligne) => void (tables[doctype] ??= []).push(ligne),
    panne: (doctype: string | null) => void (enPanne = doctype),
  };
}

// ── Une base de poche, avec les règles de la vraie ──────────────────────────
interface CanalTenu extends CanalDePasse {
  actif: boolean;
  echecsDeSuite: number;
  dernierSuccesLe: Date | null;
  creeLe: Date;
  coupeMotif: string | null;
}

function base(o: { plan?: PlanId; canaux: Array<Partial<CanalTenu> & { id: string; genre: GenreCanal; evenements: EvenementId[] }> }) {
  let horloge = A("14:00");
  const canaux = new Map<string, CanalTenu>(
    o.canaux.map((c) => [
      c.id,
      {
        adresse: `https://service.exemple/${c.id}`,
        cle: c.genre === "webhook" ? "cle-du-canal" : null,
        actif: true,
        echecsDeSuite: 0,
        dernierSuccesLe: null,
        creeLe: A("09:00"),
        coupeMotif: null,
        ...c,
      },
    ]),
  );
  const curseurs = new Map<string, { curseur: string; actifDepuis: string; releveLe: Date }>();
  const occurrences = new Map<string, { id: string; evenement: string; document: string }>();
  const envois: Array<{
    occurrenceId: string;
    canalId: string;
    etat: "attente" | "envoye" | "abandonne";
    tentatives: number;
    prochaineLe: Date;
    detail: string | null;
  }> = [];
  let plan: PlanId = o.plan ?? "starter";
  const signalements: Array<{ canalId: string; detail: string }> = [];

  const registre: Registre = {
    espace: async () => ({ plan, nom: "Atelier Durand", site: "atelier.node-os.fr" }),
    canaux: async () => [...canaux.values()].filter((c) => c.actif),
    curseurs: async () => new Map(curseurs),
    poserCurseur: async (evenement, curseur, actifDepuis) => void curseurs.set(evenement, { curseur, actifDepuis, releveLe: horloge }),
    oublierCurseurs: async (suivis) => {
      for (const e of [...curseurs.keys()]) if (!suivis.includes(e)) curseurs.delete(e);
    },
    enregistrer: async (evenement, reperages, canalIds) => {
      let nouvelles = 0;
      for (const r of reperages) {
        const cle = `${evenement}|${r.occurrence}`;
        // La contrainte d'unicité de la vraie table : une occurrence connue n'ouvre rien.
        if (occurrences.has(cle)) continue;
        const id = String(occurrences.size + 1);
        occurrences.set(cle, { id, evenement, document: r.document });
        for (const canalId of canalIds) envois.push({ occurrenceId: id, canalId, etat: "attente", tentatives: 0, prochaineLe: horloge, detail: null });
        nouvelles++;
      }
      return nouvelles;
    },
    enAttente: async (limite) =>
      envois
        .filter((e) => e.etat === "attente" && e.prochaineLe <= horloge && canaux.get(e.canalId)?.actif)
        .slice(0, limite)
        .map((e) => {
          const occ = [...occurrences.values()].find((x) => x.id === e.occurrenceId)!;
          return { occurrenceId: e.occurrenceId, canalId: e.canalId, evenement: occ.evenement, document: occ.document, tentatives: e.tentatives };
        }),
    conclure: async (canalId, ids, etat, detail) => {
      for (const e of envois) {
        if (e.canalId === canalId && ids.includes(e.occurrenceId) && e.etat === "attente") Object.assign(e, { etat, detail, tentatives: e.tentatives + 1 });
      }
    },
    reporter: async (canalId, ids, secondes, detail) => {
      for (const e of envois) {
        if (e.canalId === canalId && ids.includes(e.occurrenceId) && e.etat === "attente") {
          Object.assign(e, { tentatives: e.tentatives + 1, prochaineLe: new Date(horloge.getTime() + secondes * 1000), detail });
        }
      }
    },
    noter: async (canalId, succes) => {
      const c = canaux.get(canalId);
      if (!c) return null;
      c.echecsDeSuite = succes ? 0 : c.echecsDeSuite + 1;
      if (succes) c.dernierSuccesLe = horloge;
      return { echecsDeSuite: c.echecsDeSuite, dernierSuccesLe: c.dernierSuccesLe, creeLe: c.creeLe };
    },
    couper: async (canalId, motif) => {
      const c = canaux.get(canalId);
      if (c) Object.assign(c, { actif: false, coupeMotif: motif });
      for (const e of envois) if (e.canalId === canalId && e.etat === "attente") Object.assign(e, { etat: "abandonne", detail: motif });
    },
    // Dit sur l'écran, sans rien compter : ni le compteur d'échecs ni le dernier succès ne bougent.
    signaler: async (canalId, detail) => void signalements.push({ canalId, detail }),
  };

  return {
    registre,
    canaux,
    curseurs,
    envois,
    occurrences,
    signalements,
    a: (hhmm: string, jour?: string) => void (horloge = A(hhmm, jour)),
    maintenant: () => horloge,
    forfait: (p: PlanId) => void (plan = p),
  };
}

// ── Un réseau de poche ──────────────────────────────────────────────────────
function reseau() {
  const partis: Array<{ adresse: string; corps: Record<string, unknown>; brut: string; enTetes: Record<string, string> }> = [];
  const reponses = new Map<string, Array<ReponseEnvoi | Error>>();
  const poster = async (adresse: string, corps: string, enTetes: Record<string, string> = {}): Promise<ReponseEnvoi> => {
    partis.push({ adresse, corps: JSON.parse(corps) as Record<string, unknown>, brut: corps, enTetes });
    const prevue = reponses.get(adresse)?.shift();
    if (prevue instanceof Error) throw prevue;
    return prevue ?? { statut: 200, corps: "ok", attendreS: null };
  };
  return {
    poster,
    partis,
    /** Programme les prochaines réponses d'une adresse, dans l'ordre. */
    repondra: (canalId: string, ...suite: Array<number | [number, string] | Error>) =>
      void reponses.set(
        `https://service.exemple/${canalId}`,
        suite.map((s) => (s instanceof Error ? s : { statut: Array.isArray(s) ? s[0] : s, corps: Array.isArray(s) ? s[1] : "", attendreS: null })),
      ),
    vers: (canalId: string) => partis.filter((p) => p.adresse === `https://service.exemple/${canalId}`),
    textes: (canalId: string) => partis.filter((p) => p.adresse === `https://service.exemple/${canalId}`).map((p) => String(p.corps.text ?? p.corps.content)),
  };
}

function monde(o: Parameters<typeof base>[0], tables: Record<string, Ligne[]> = {}) {
  const b = base(o);
  const f = frappe(tables);
  const r = reseau();
  const moyens: Moyens = { registre: b.registre, lire: f.lire, poster: r.poster, lienDe: (site, chemin) => `https://${site}${chemin}` };
  /** Avance l'horloge et rejoue une passe. */
  const passe = (hhmm: string, jour?: string) => {
    b.a(hhmm, jour);
    return executerPasse(moyens, b.maintenant());
  };
  return { ...b, frappe: f, reseau: r, passe, moyens };
}

const piste = (n: number, creation: string): Ligne => ({ name: `L-${n}`, lead_name: `Piste ${n}`, organization: `Société ${n}`, creation });

// ─────────────────────────────────────────────────────────────────────────────

describe("⚠️  brancher un canal ne fait pas remonter l'historique", () => {
  test("la première passe pose le début de la surveillance, et n'annonce rien de ce qui existe déjà", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] }, { "CRM Lead": [piste(1, F("09:00")), piste(2, F("13:59"))] });
    const bilan = await m.passe("14:00");
    assert.deepEqual(bilan, { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
    assert.equal(m.reseau.partis.length, 0);
    // ⚠️  Le point de départ est la dernière valeur lue CHEZ FRAPPE — pas l'heure de la passe.
    assert.deepEqual(m.curseurs.get("piste_creee"), { curseur: F("13:59"), actifDepuis: F("13:59"), releveLe: A("14:00") });

    // Et les passes suivantes non plus, alors que la dernière piste est relue à chacune.
    for (const heure of ["14:02", "14:04"]) await m.passe(heure);
    assert.equal(m.reseau.partis.length, 0);
    assert.equal(m.envois.length, 0, "ce qui existait est connu, sans aucun envoi ouvert");

    m.frappe.ajouter("CRM Lead", piste(3, F("14:05")));
    assert.equal((await m.passe("14:06")).envoyes, 1, "la suivante, elle, est annoncée");
  });

  test("un espace où rien n'existe encore : la toute première piste est annoncée", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    assert.equal(m.curseurs.get("piste_creee")?.curseur, PLANCHER);
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    assert.equal((await m.passe("14:02")).envoyes, 1);
  });
});

describe("ce qui doit partir part — une fois", () => {
  test("une piste créée après le branchement arrive dans le salon, avec son lien", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));

    const bilan = await m.passe("14:02");
    assert.deepEqual(bilan, { reperes: 1, envoyes: 1, echecs: 0, coupes: 0, erreurs: 0 });
    assert.deepEqual(m.reseau.textes("ventes"), [
      "🆕 Nouvelle piste — *Piste 1* · Société 1\n<https://atelier.node-os.fr/crm/pistes/L-1|Ouvrir dans NØDE OS>",
    ]);
  });

  test("⚠️  elle n'est annoncée qu'UNE fois, alors que la relève la relit à chaque passe", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    await m.passe("14:02");
    for (const heure of ["14:04", "14:06", "14:08"]) {
      const bilan = await m.passe(heure);
      assert.deepEqual(bilan, { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 }, heure);
    }
    assert.equal(m.reseau.partis.length, 1);
    // La relève a bien relu la piste (filtre « supérieur ou égal ») : c'est la mémoire des occurrences qui l'a écartée.
    assert.ok(m.frappe.lectures.filter((l) => l.doctype === "CRM Lead").length >= 4);
  });

  test("chaque canal ne reçoit que les événements qu'il suit", async () => {
    const m = monde({
      canaux: [
        { id: "ventes", genre: "slack", evenements: ["piste_creee"] },
        { id: "compta", genre: "discord", evenements: ["paiement_recu"] },
      ],
    });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.frappe.ajouter("Payment Entry", { name: "ACC-PAY-1", docstatus: 1, payment_type: "Receive", party_name: "Société 1", received_amount: 1200, paid_to_account_currency: "EUR", mode_of_payment: "Virement", creation: F("14:01"), modified: F("14:01") });
    await m.passe("14:02");

    assert.equal(m.reseau.vers("ventes").length, 1);
    assert.match(m.reseau.textes("ventes")[0], /Nouvelle piste/);
    assert.equal(m.reseau.vers("compta").length, 1);
    assert.match(m.reseau.textes("compta")[0], /Paiement reçu — \*\*Société 1\*\*/);
    assert.deepEqual(m.reseau.vers("compta")[0].corps.allowed_mentions, { parse: [] });
  });

  test("deux canaux abonnés au même événement le reçoivent tous les deux", async () => {
    const m = monde({
      canaux: [
        { id: "ventes", genre: "slack", evenements: ["piste_creee"] },
        { id: "direction", genre: "google_chat", evenements: ["piste_creee"] },
      ],
    });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    assert.equal((await m.passe("14:02")).envoyes, 2);
    assert.equal(m.reseau.vers("ventes").length, 1);
    assert.equal(m.reseau.vers("direction").length, 1);
  });

  test("⚠️  un canal créé APRÈS une occurrence ne la reçoit pas : pas de vieilles nouvelles", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    await m.passe("14:02");

    m.canaux.set("nouveau", { id: "nouveau", genre: "slack", adresse: "https://service.exemple/nouveau", cle: null, evenements: ["piste_creee"], actif: true, echecsDeSuite: 0, dernierSuccesLe: null, creeLe: A("14:03"), coupeMotif: null });
    await m.passe("14:04");
    assert.equal(m.reseau.vers("nouveau").length, 0);

    m.frappe.ajouter("CRM Lead", piste(2, F("14:05")));
    await m.passe("14:06");
    assert.deepEqual(m.reseau.vers("nouveau").length, 1, "il reçoit ce qui survient ensuite");
    assert.equal(m.reseau.vers("ventes").length, 2);
  });
});

describe("⚠️  une reprise de données n'inonde pas un salon", () => {
  test("trois cents pistes importées d'un coup : quelques messages qui comptent, pas trois cents lignes", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 0; i < 300; i++) m.frappe.ajouter("CRM Lead", piste(i, `2026-10-06 14:01:${String(i % 60).padStart(2, "0")}.${String(i).padStart(6, "0")}`));

    const bilan = await m.passe("14:02");
    assert.equal(bilan.reperes, 300, "toutes sont repérées dans la même passe");
    assert.equal(bilan.envoyes, 300);
    assert.equal(m.reseau.partis.length, 1, "UN message");
    assert.match(m.reseau.textes("ventes")[0], /^🆕 \*300 nouvelles pistes\* — .* et 297 autres\n<https:\/\/atelier\.node-os\.fr\/crm\/pistes\|Voir dans NØDE OS>$/);
    assert.equal((await m.passe("14:04")).envoyes, 0);
  });

  test("une automatisation, elle, reçoit UNE fiche par message — c'est ce que ses scénarios attendent", async () => {
    const m = monde({ canaux: [{ id: "zap", genre: "webhook", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 1; i <= 5; i++) m.frappe.ajouter("CRM Lead", piste(i, F(`14:01`).replace(".000000", `.00000${i}`)));
    await m.passe("14:02");

    assert.equal(m.reseau.vers("zap").length, 5);
    assert.deepEqual(m.reseau.vers("zap").map((p) => (p.corps.document as { identifiant: string }).identifiant), ["L-1", "L-2", "L-3", "L-4", "L-5"]);
    for (const p of m.reseau.vers("zap")) {
      assert.equal(p.corps.essai, false);
      assert.equal(p.enTetes["X-NodeOS-Signature"], `sha256=${createHmac("sha256", "cle-du-canal").update(p.brut).digest("hex")}`);
    }
    // Chaque fiche porte son numéro d'occurrence : cinq fiches, cinq numéros.
    assert.equal(new Set(m.reseau.vers("zap").map((p) => p.enTetes["X-NodeOS-Identifiant"])).size, 5);
  });

  test("⚠️  une nouvelle tentative porte le MÊME numéro : c'est lui qui permet à l'outil d'écarter un doublon", async () => {
    const m = monde({ canaux: [{ id: "zap", genre: "webhook", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.reseau.repondra("zap", 502);
    await m.passe("14:02");
    await m.passe("14:05");
    const numeros = m.reseau.vers("zap").map((p) => p.enTetes["X-NodeOS-Identifiant"]);
    assert.equal(numeros.length, 2);
    assert.equal(numeros[0], numeros[1]);
    assert.ok(numeros[0] && numeros[0] !== "essai");
  });

  test("⚠️  …mais pas plus de quarante par passe : la suite attend deux minutes", async () => {
    const m = monde({ canaux: [{ id: "zap", genre: "webhook", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 0; i < 90; i++) m.frappe.ajouter("CRM Lead", piste(i, `2026-10-06 14:01:00.${String(i).padStart(6, "0")}`));
    assert.equal((await m.passe("14:02")).envoyes, 40);
    assert.equal((await m.passe("14:04")).envoyes, 40);
    assert.equal((await m.passe("14:06")).envoyes, 10);
    assert.equal(new Set(m.reseau.vers("zap").map((p) => (p.corps.document as { identifiant: string }).identifiant)).size, 90, "chacune une fois");
  });
});

describe("une affaire gagnée", () => {
  const statuts = [{ name: "Won", type: "Won" }, { name: "Signé chez le notaire", type: "Won" }, { name: "Lost", type: "Lost" }, { name: "Negotiation", type: "Ongoing" }];
  const affaire = (n: number): Ligne => ({ name: `D-${n}`, organization: `Société ${n}`, deal_value: 12400, currency: "EUR", status: "Won", creation: F("08:00", "2026-09-01"), modified: F("14:01") });
  const passage = (n: number, vers: string, quand: string): Ligne => ({ name: `log-${n}-${quand}`, parent: `D-${n}`, parenttype: "CRM Deal", to: vers, to_date: quand });

  test("elle est annoncée au passage à l'état gagné — y compris un état que le client a créé", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee"] }] }, { "CRM Deal Status": statuts, "CRM Deal": [affaire(1), affaire(2)] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Won", U("14:01")));
    m.frappe.ajouter("CRM Status Change Log", passage(2, "Signé chez le notaire", U("14:01")));
    await m.passe("14:02");
    assert.equal(m.reseau.partis.length, 1);
    const texte = m.reseau.textes("ventes")[0].replace(/[  ]/g, " ");
    assert.ok(texte.includes("🎉 Affaire gagnée — *Société 1* · 12 400,00 €"));
    assert.ok(texte.includes("🎉 Affaire gagnée — *Société 2* · 12 400,00 €"));
    // La table enfant est lue à travers son parent — Frappe refuse autrement.
    assert.equal(m.frappe.lectures.find((l) => l.doctype === "CRM Status Change Log")?.parent, "CRM Deal");
  });

  test("⚠️  une affaire gagnée AVANT le branchement, retouchée depuis, n'est pas annoncée", async () => {
    const m = monde(
      { canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee"] }] },
      { "CRM Deal Status": statuts, "CRM Deal": [affaire(1)], "CRM Status Change Log": [passage(1, "Won", U("10:00", "2026-09-15"))] },
    );
    await m.passe("14:00");
    // Quelqu'un ajoute une note à l'affaire : sa date de modification bouge, pas celle du passage.
    m.frappe.tables["CRM Deal"][0].modified = F("14:01");
    await m.passe("14:02");
    await m.passe("14:04");
    assert.equal(m.reseau.partis.length, 0, "le dernier gain connu au branchement n'est pas une nouvelle");
  });

  test("⚠️  le journal est daté en temps universel, les fiches à l'heure de Paris : la relève ne s'y trompe pas", async () => {
    // L'état exact relevé sur le bac à sable : à la même seconde, `creation` dit
    // 14 h 01 et le journal 12 h 01. Un curseur posé à « maintenant, heure de
    // Paris » aurait eu deux heures d'avance sur le journal, pour toujours.
    const m = monde(
      { canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee", "affaire_creee"] }] },
      { "CRM Deal Status": statuts, "CRM Deal": [affaire(1)], "CRM Status Change Log": [passage(1, "Negotiation", U("13:30"))] },
    );
    await m.passe("14:00");
    assert.equal(m.curseurs.get("affaire_gagnee")?.curseur, U("13:30"), "le curseur du journal vit dans l'horloge du journal");
    assert.equal(m.curseurs.get("affaire_creee")?.curseur, F("08:00", "2026-09-01"), "celui des fiches, dans celle des fiches");
    assert.ok(U("14:01") < "2026-10-06 14:00:00", "le gain de 14 h 01 est écrit « 12:01 » : antérieur à l'heure de Paris du branchement");

    m.frappe.ajouter("CRM Status Change Log", passage(1, "Won", U("14:01")));
    assert.equal((await m.passe("14:02")).envoyes, 1);
  });

  test("perdue, ou simplement avancée : rien", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee"] }] }, { "CRM Deal Status": statuts, "CRM Deal": [affaire(1)] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Lost", U("14:01")));
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Negotiation", U("14:01")));
    await m.passe("14:02");
    assert.equal(m.reseau.partis.length, 0);
  });

  test("rouverte puis regagnée : c'est une seconde vente, annoncée une seconde fois — et pas une troisième", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee"] }] }, { "CRM Deal Status": statuts, "CRM Deal": [affaire(1)] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Won", U("14:01")));
    await m.passe("14:02");
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Negotiation", U("14:10")));
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Won", U("14:20")));
    await m.passe("14:22");
    await m.passe("14:24");
    assert.equal(m.reseau.partis.length, 2);
  });

  test("⚠️  Frappe a recréé les lignes du journal (nouveaux noms, mêmes instants) : pas de doublon", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee"] }] }, { "CRM Deal Status": statuts, "CRM Deal": [affaire(1)] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Won", U("14:01")));
    await m.passe("14:02");
    m.frappe.tables["CRM Status Change Log"][0].name = "un-tout-autre-nom";
    await m.passe("14:04");
    assert.equal(m.reseau.partis.length, 1);
  });

  test("un espace sans aucun état « gagné » : rien à surveiller, et rien ne casse", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["affaire_gagnee"] }] }, { "CRM Deal Status": [{ name: "Lost", type: "Lost" }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Status Change Log", passage(1, "Won", U("14:01")));
    assert.deepEqual(await m.passe("14:02"), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
    assert.equal(m.reseau.partis.length, 0);
  });
});

describe("une facture, une commande, un paiement", () => {
  const facture = (n: number, o: Partial<Ligne> = {}): Ligne => ({
    name: `ACC-SINV-${n}`, customer_name: `Société ${n}`, grand_total: 3420, currency: "EUR", due_date: "2026-11-05",
    docstatus: 1, is_return: 0, creation: F("14:01"), modified: F("14:01"), ...o,
  });

  test("un brouillon n'est rien ; sa validation est l'événement", async () => {
    const m = monde({ canaux: [{ id: "compta", genre: "slack", evenements: ["facture_emise"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("Sales Invoice", facture(1, { docstatus: 0 }));
    await m.passe("14:02");
    assert.equal(m.reseau.partis.length, 0);

    Object.assign(m.frappe.tables["Sales Invoice"][0], { docstatus: 1, modified: F("14:03") });
    await m.passe("14:04");
    assert.equal(m.reseau.partis.length, 1);
    assert.match(m.reseau.textes("compta")[0].replace(/[  ]/g, " "), /^🧾 Facture émise — \*Société 1\* · 3 420,00 € TTC · échéance le 05\/11\/2026 · n° ACC-SINV-1\n/);
  });

  test("⚠️  retouchée après coup (un règlement la fait passer à « payée »), elle n'est PAS réannoncée", async () => {
    const m = monde({ canaux: [{ id: "compta", genre: "slack", evenements: ["facture_emise"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("Sales Invoice", facture(1));
    await m.passe("14:02");
    for (const [heure, modifiee] of [["14:10", "14:09"], ["15:00", "14:59"], ["16:00", "15:59"]]) {
      m.frappe.tables["Sales Invoice"][0].modified = F(modifiee);
      await m.passe(heure);
    }
    assert.equal(m.reseau.partis.length, 1);
  });

  test("⚠️  une facture d'AVANT le branchement, retouchée depuis, n'est jamais annoncée", async () => {
    const m = monde({ canaux: [{ id: "compta", genre: "slack", evenements: ["facture_emise"] }] }, { "Sales Invoice": [facture(1, { creation: F("09:00", "2026-03-12"), modified: F("09:00", "2026-03-12") })] });
    await m.passe("14:00");
    m.frappe.tables["Sales Invoice"][0].modified = F("14:01");
    await m.passe("14:02");
    await m.passe("14:04");
    assert.equal(m.reseau.partis.length, 0);
  });

  test("⚠️  la plus récente des factures déjà validées n'est pas annoncée non plus, même si une autre a été modifiée après elle", async () => {
    // Le cas qui passait entre les mailles : la facture 2 est la DERNIÈRE créée
    // (elle est donc la borne « créée depuis »), mais la 1 est la dernière
    // MODIFIÉE (elle est la borne du curseur). Une retouche de la 2 la ferait
    // passer les deux filtres — seule son inscription au branchement l'arrête.
    const m = monde(
      { canaux: [{ id: "compta", genre: "slack", evenements: ["facture_emise"] }] },
      {
        "Sales Invoice": [
          facture(1, { creation: F("09:00", "2026-09-01"), modified: F("13:00") }),
          facture(2, { creation: F("09:00", "2026-10-01"), modified: F("09:00", "2026-10-01") }),
        ],
      },
    );
    await m.passe("14:00");
    assert.deepEqual(m.curseurs.get("facture_emise"), { curseur: F("13:00"), actifDepuis: F("09:00", "2026-10-01"), releveLe: A("14:00") });
    m.frappe.tables["Sales Invoice"][1].modified = F("14:01");
    await m.passe("14:02");
    assert.equal(m.reseau.partis.length, 0);
  });

  test("un brouillon qui existait au branchement, validé ensuite, est bien annoncé", async () => {
    const m = monde({ canaux: [{ id: "compta", genre: "slack", evenements: ["facture_emise"] }] }, { "Sales Invoice": [facture(1, { docstatus: 0, creation: F("13:00"), modified: F("13:00") })] });
    await m.passe("14:00");
    Object.assign(m.frappe.tables["Sales Invoice"][0], { docstatus: 1, modified: F("14:01") });
    assert.equal((await m.passe("14:02")).envoyes, 1);
  });

  test("un avoir n'annonce pas une vente ; un règlement fournisseur n'est pas une recette", async () => {
    const m = monde({ canaux: [{ id: "compta", genre: "slack", evenements: ["facture_emise", "paiement_recu"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("Sales Invoice", facture(1, { is_return: 1 }));
    m.frappe.ajouter("Payment Entry", { name: "ACC-PAY-1", docstatus: 1, payment_type: "Pay", party_name: "Fournisseur", received_amount: 800, creation: F("14:01"), modified: F("14:01") });
    await m.passe("14:02");
    assert.equal(m.reseau.partis.length, 0);
  });

  test("une commande validée", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["commande_validee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("Sales Order", { name: "SAL-ORD-7", customer_name: "Société 7", grand_total: 990, currency: "EUR", docstatus: 1, creation: F("14:01"), modified: F("14:01") });
    await m.passe("14:02");
    assert.match(m.reseau.textes("ventes")[0].replace(/[  ]/g, " "), /^✅ Commande validée — \*Société 7\* · 990,00 € TTC · n° SAL-ORD-7\n<https:\/\/atelier\.node-os\.fr\/erp\/commandes\/SAL-ORD-7\|/);
  });
});

describe("⚠️  une panne ne fait rien perdre, et rien doubler", () => {
  const depart = async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    return m;
  };

  test("Slack en panne dix minutes : le message attend, puis part — une seule fois", async () => {
    const m = await depart();
    m.reseau.repondra("ventes", 503, 503);
    assert.deepEqual(await m.passe("14:02"), { reperes: 1, envoyes: 0, echecs: 1, coupes: 0, erreurs: 0 });
    // Trop tôt : la tentative suivante est dans deux minutes.
    assert.equal((await m.passe("14:03")).echecs, 0);
    assert.equal(m.reseau.partis.length, 1);
    // Deuxième tentative, encore un refus : la suivante est dans dix minutes.
    assert.equal((await m.passe("14:04")).echecs, 1);
    assert.equal((await m.passe("14:10")).envoyes, 0);
    // Troisième : Slack est revenu.
    assert.deepEqual(await m.passe("14:14"), { reperes: 0, envoyes: 1, echecs: 0, coupes: 0, erreurs: 0 });
    assert.equal(m.reseau.partis.length, 3);
    assert.equal((await m.passe("14:16")).envoyes, 0, "et il n'est pas renvoyé");
    assert.equal(m.canaux.get("ventes")?.echecsDeSuite, 0, "le compteur d'échecs est remis à zéro");
  });

  test("le service ne répond pas du tout (délai, connexion refusée) : même traitement", async () => {
    const m = await depart();
    m.reseau.repondra("ventes", new EnvoiImpossible("delai", "Aucune réponse."));
    assert.equal((await m.passe("14:02")).echecs, 1);
    assert.equal(m.envois[0].etat, "attente");
    assert.equal(m.envois[0].detail, "Le service n'a pas répondu à temps.");
    assert.equal((await m.passe("14:04")).envoyes, 1);
  });

  test("un salon : au bout d'une demi-heure de refus, on renonce — la nouvelle est périmée", async () => {
    const m = await depart();
    m.reseau.repondra("ventes", 500, 500, 500, 500, 500);
    for (const heure of ["14:02", "14:04", "14:14", "14:34"]) await m.passe(heure);
    assert.equal(m.envois[0].etat, "abandonne");
    assert.equal(m.envois[0].tentatives, 4);
    await m.passe("15:30");
    assert.equal(m.reseau.partis.length, 4, "plus aucune tentative");
    assert.equal(m.canaux.get("ventes")?.actif, true, "le canal, lui, reste en service");
  });

  test("⚠️  Frappe injoignable pendant la relève : le curseur n'avance pas, et rien n'est perdu", async () => {
    const m = await depart();
    m.frappe.panne("CRM Lead");
    const avant = m.curseurs.get("piste_creee")?.curseur;
    const pendant = await m.passe("14:02");
    assert.equal(pendant.erreurs, 1);
    assert.equal(m.curseurs.get("piste_creee")?.curseur, avant);

    m.frappe.panne(null);
    assert.deepEqual(await m.passe("14:04"), { reperes: 1, envoyes: 1, echecs: 0, coupes: 0, erreurs: 0 });
  });

  test("⚠️  Frappe injoignable au moment de relire la fiche : ce n'est pas un échec du canal", async () => {
    const m = await depart();
    // La relève passe, puis Frappe tombe avant la relecture : on simule en deux temps.
    const vraieLecture = m.moyens.lire;
    let appels = 0;
    m.moyens.lire = (async (doctype: string, params: never) => {
      appels++;
      if (appels === 2) throw Object.assign(new Error("Frappe 502"), { status: 502 });
      return vraieLecture(doctype, params);
    }) as Lire;

    const pendant = await m.passe("14:02");
    assert.deepEqual(pendant, { reperes: 1, envoyes: 0, echecs: 0, coupes: 0, erreurs: 1 });
    assert.equal(m.envois[0].tentatives, 0, "aucune tentative comptée");
    assert.equal(m.canaux.get("ventes")?.echecsDeSuite, 0);

    assert.equal((await m.passe("14:04")).envoyes, 1);
  });

  test("la fiche a été supprimée entre-temps : il n'y a plus rien à annoncer", async () => {
    const m = await depart();
    m.reseau.repondra("ventes", 503);
    await m.passe("14:02");
    m.frappe.tables["CRM Lead"].length = 0;
    await m.passe("14:04");
    assert.equal(m.envois[0].etat, "abandonne");
    assert.equal(m.envois[0].detail, "La fiche n'existe plus.");
    assert.equal(m.reseau.partis.length, 1);
  });

  test("une automatisation en panne : on s'arrête au premier refus au lieu de la marteler", async () => {
    const m = monde({ canaux: [{ id: "zap", genre: "webhook", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 1; i <= 5; i++) m.frappe.ajouter("CRM Lead", piste(i, `2026-10-06 14:01:00.00000${i}`));
    m.reseau.repondra("zap", 200, 500);
    const bilan = await m.passe("14:02");
    assert.equal(bilan.envoyes, 1);
    assert.equal(bilan.echecs, 1);
    assert.equal(m.reseau.vers("zap").length, 2, "la troisième, la quatrième et la cinquième attendent");
    // Tout finit par partir, chacune une fois.
    for (const heure of ["14:04", "14:06", "14:08"]) await m.passe(heure);
    assert.equal(m.envois.filter((e) => e.etat === "envoye").length, 5);
    const identifiants = m.reseau.vers("zap").map((p) => (p.corps.document as { identifiant: string }).identifiant);
    assert.equal(identifiants.filter((x) => x === "L-2").length, 2, "celle qui a été refusée a été retentée");
    assert.equal(new Set(identifiants).size, 5);
  });
});

describe("⚠️  une adresse qui n'existe plus coupe le canal — et l'écran saura pourquoi", () => {
  test("Slack répond « no_service » : le canal est coupé, ce qui l'attendait est abandonné, l'autre canal continue", async () => {
    const m = monde({
      canaux: [
        { id: "ventes", genre: "slack", evenements: ["piste_creee"] },
        { id: "direction", genre: "discord", evenements: ["piste_creee"] },
      ],
    });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.reseau.repondra("ventes", [404, "no_service"]);

    const bilan = await m.passe("14:02");
    assert.deepEqual(bilan, { reperes: 1, envoyes: 1, echecs: 1, coupes: 1, erreurs: 0 });
    assert.equal(m.canaux.get("ventes")?.actif, false);
    assert.equal(m.canaux.get("ventes")?.coupeMotif, "Slack ne connaît plus cette adresse : le webhook a été supprimé ou désactivé.");
    assert.equal(m.envois.find((e) => e.canalId === "ventes")?.etat, "abandonne");
    assert.equal(m.canaux.get("direction")?.actif, true);

    m.frappe.ajouter("CRM Lead", piste(2, F("14:03")));
    await m.passe("14:04");
    assert.equal(m.reseau.vers("ventes").length, 1, "plus rien ne part vers l'adresse morte");
    assert.equal(m.reseau.vers("direction").length, 2);
  });

  test("plus aucune réponse depuis trois jours : coupé d'office, avec la dernière réponse", async () => {
    const m = monde({ canaux: [{ id: "zap", genre: "webhook", evenements: ["piste_creee"], echecsDeSuite: 11, creeLe: A("09:00", "2026-10-01") }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.reseau.repondra("zap", 502);
    assert.equal((await m.passe("14:02")).coupes, 1);
    assert.equal(m.canaux.get("zap")?.coupeMotif, "Plus aucune réponse depuis trois jours. Dernière tentative : Le service est momentanément indisponible (réponse 502).");
  });

  test("⚠️  un 404 d'automatisation ne coupe PAS : un scénario qu'on est en train de régler répond 404", async () => {
    const m = monde({ canaux: [{ id: "zap", genre: "webhook", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.reseau.repondra("zap", [404, "webhook not registered"]);
    assert.equal((await m.passe("14:02")).coupes, 0);
    assert.equal(m.canaux.get("zap")?.actif, true);
    assert.equal((await m.passe("14:04")).envoyes, 1, "activé entre-temps : la fiche arrive");
  });
});

describe("ce qui ne doit pas se déverser d'un coup", () => {
  test("⚠️  la relève était arrêtée depuis plus d'un jour : elle repart de maintenant, sans l'arriéré", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 0; i < 20; i++) m.frappe.ajouter("CRM Lead", piste(i, F("09:00", "2026-10-07")));

    const reprise = await m.passe("15:00", "2026-10-08");
    assert.deepEqual(reprise, { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
    assert.equal(m.curseurs.get("piste_creee")?.curseur, F("09:00", "2026-10-07"), "le curseur repart de la dernière piste existante");
    assert.equal((await m.passe("15:01", "2026-10-08")).envoyes, 0, "et les vingt de la veille ne sont pas annoncées");
    m.frappe.ajouter("CRM Lead", piste(99, F("15:01", "2026-10-08")));
    assert.equal((await m.passe("15:02", "2026-10-08")).envoyes, 1);
  });

  test("une interruption courte (un déploiement, une heure de panne) est rattrapée", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:30")));
    assert.equal((await m.passe("15:10")).envoyes, 1);
  });

  test("⚠️  un événement décoché puis recoché repart de maintenant", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.canaux.get("ventes")!.evenements = ["affaire_creee"];
    await m.passe("14:02");
    assert.equal(m.curseurs.has("piste_creee"), false, "le curseur de l'événement abandonné est oublié");

    m.frappe.ajouter("CRM Lead", piste(1, F("14:03")));
    m.canaux.get("ventes")!.evenements = ["piste_creee"];
    await m.passe("14:04");
    await m.passe("14:06");
    assert.equal(m.reseau.partis.length, 0, "la piste créée pendant que l'événement était décoché n'est pas annoncée");
  });

  test("un canal coupé par le Dirigeant ne reçoit plus rien, et plus aucun événement n'est relevé", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.canaux.get("ventes")!.actif = false;
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    const lecturesAvant = m.frappe.lectures.length;
    assert.deepEqual(await m.passe("14:02"), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
    assert.equal(m.frappe.lectures.length, lecturesAvant, "Frappe n'est pas interrogé pour rien");
    assert.equal(m.curseurs.size, 0);
  });
});

describe("le forfait", () => {
  test("⚠️  revenu au Freemium, l'espace n'a plus de gestion : ses événements ne sont plus relevés", async () => {
    const m = monde({ canaux: [{ id: "tout", genre: "slack", evenements: ["piste_creee", "facture_emise", "paiement_recu"] }] });
    await m.passe("14:00");
    assert.deepEqual([...m.curseurs.keys()].sort(), ["facture_emise", "paiement_recu", "piste_creee"]);

    m.forfait("freemium");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    const lecturesAvant = m.frappe.lectures.length;
    await m.passe("14:02");
    assert.deepEqual([...m.curseurs.keys()], ["piste_creee"]);
    assert.deepEqual([...new Set(m.frappe.lectures.slice(lecturesAvant).map((l) => l.doctype))], ["CRM Lead"], "ni facture ni paiement ne sont lus");
    assert.equal(m.reseau.partis.length, 1, "le CRM, lui, continue");
  });

  test("⚠️  ce qui attendait pour un événement que le forfait ne porte plus est ABANDONNÉ — pas gardé pour le jour où il remonte", async () => {
    const m = monde({ canaux: [{ id: "compta", genre: "slack", evenements: ["paiement_recu"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("Payment Entry", { name: "ACC-PAY-1", docstatus: 1, payment_type: "Receive", party_name: "Société 1", received_amount: 1200, paid_to_account_currency: "EUR", creation: F("14:01"), modified: F("14:01") });
    m.reseau.repondra("compta", 503);
    assert.equal((await m.passe("14:02")).echecs, 1);
    assert.equal(m.envois[0].etat, "attente");

    m.forfait("freemium");
    await m.passe("14:05");
    assert.equal(m.envois[0].etat, "abandonne");
    assert.equal(m.envois[0].detail, "Le forfait ne comprend plus cet événement.");

    // Trois mois plus tard, le forfait remonte : le paiement d'alors ne ressort pas.
    m.forfait("starter");
    await m.passe("09:00", "2027-01-06");
    await m.passe("09:02", "2027-01-06");
    assert.equal(m.reseau.partis.length, 1, "seule la tentative d'origine est partie");
  });
});

describe("le message d'essai", () => {
  const contexte = { espace: "Atelier Durand", lienDe: (chemin: string) => `https://atelier.node-os.fr${chemin}` };
  const maintenant = A("14:00");

  test("un salon : une phrase qui dit ce qui arrivera, et le verdict du service", async () => {
    const r = reseau();
    const v = await essayer(r.poster, { genre: "slack", adresse: "https://service.exemple/ventes", cle: null, evenements: ["piste_creee"] }, contexte, maintenant);
    assert.equal(v.succes, true);
    assert.equal(r.textes("ventes")[0], "✅ *NØDE OS est relié à ce salon* — Atelier Durand\nVous recevrez ici : nouvelle piste.");
  });

  test("une automatisation : un exemple complet du premier événement suivi, signé et marqué comme essai", async () => {
    const r = reseau();
    await essayer(r.poster, { genre: "webhook", adresse: "https://service.exemple/zap", cle: "cle-du-canal", evenements: ["facture_emise", "paiement_recu"] }, contexte, maintenant);
    const [p] = r.vers("zap");
    assert.equal(p.corps.evenement, "facture_emise");
    assert.equal(p.corps.essai, true);
    assert.equal((p.corps.document as { identifiant: string }).identifiant, "ACC-SINV-EXEMPLE");
    assert.equal(p.enTetes["X-NodeOS-Signature"], `sha256=${createHmac("sha256", "cle-du-canal").update(p.brut).digest("hex")}`);
  });

  test("⚠️  un refus est rendu avec ses mots — c'est lui qui empêchera d'enregistrer un canal muet", async () => {
    const r = reseau();
    r.repondra("ventes", [404, "no_service"]);
    const v = await essayer(r.poster, { genre: "slack", adresse: "https://service.exemple/ventes", cle: null, evenements: ["piste_creee"] }, contexte, maintenant);
    assert.equal(v.succes, false);
    assert.match(v.detail, /supprimé ou désactivé/);

    r.repondra("ventes", new EnvoiImpossible("adresse_interne", "interne"));
    const interne = await essayer(r.poster, { genre: "slack", adresse: "https://service.exemple/ventes", cle: null, evenements: [] }, contexte, maintenant);
    assert.match(interne.detail, /réseau interne/);
  });
});

describe("le point de départ de la surveillance", () => {
  const etats = { "CRM Deal Status": [{ name: "Won", type: "Won" }, { name: "Lost", type: "Lost" }] };

  test("un espace où rien n'existe encore part du plancher, pour chaque événement — et ne connaît rien", async () => {
    for (const evenement of ["piste_creee", "affaire_creee", "affaire_gagnee", "commande_validee", "facture_emise", "paiement_recu"] as const) {
      const a = await amorcer(evenement, frappe(etats).lire);
      assert.deepEqual(a, { etat: { curseur: PLANCHER, actifDepuis: PLANCHER }, connues: [] }, evenement);
    }
  });

  test("une création : la dernière fiche existante est la borne, et elle est déjà connue", async () => {
    const f = frappe({ "CRM Lead": [piste(1, F("09:00")), piste(2, F("13:59")), piste(3, F("11:00"))] });
    const a = await amorcer("piste_creee", f.lire);
    assert.equal(a.etat.curseur, F("13:59"));
    assert.deepEqual(a.connues, [{ occurrence: "L-2", document: "L-2" }]);
  });

  test("⚠️  le journal des statuts : la borne est le DERNIER PASSAGE, quel qu'il soit — il n'est « connu » que si c'est un gain", async () => {
    const journal = (vers: string, quand: string) => ({ name: `l-${quand}`, parent: "D-1", parenttype: "CRM Deal", to: vers, to_date: quand });
    // Le dernier passage est une perte : rien à connaître, mais la borne est bien la sienne.
    const perdu = await amorcer("affaire_gagnee", frappe({ ...etats, "CRM Status Change Log": [journal("Won", U("09:00")), journal("Lost", U("13:00"))] }).lire);
    assert.equal(perdu.etat.curseur, U("13:00"));
    assert.deepEqual(perdu.connues, []);
    // Le dernier passage est un gain : il est connu, pour ne pas être annoncé à la passe suivante.
    const gagne = await amorcer("affaire_gagnee", frappe({ ...etats, "CRM Status Change Log": [journal("Won", U("13:00"))] }).lire);
    assert.deepEqual(gagne.connues, [{ occurrence: `D-1@${U("13:00")}`, document: "D-1" }]);
    // La ligne ouverte du journal (pas encore de date de fin) ne compte pas.
    const ouverte = await amorcer("affaire_gagnee", frappe({ ...etats, "CRM Status Change Log": [{ name: "l", parent: "D-1", parenttype: "CRM Deal", to: "", to_date: null }] }).lire);
    assert.equal(ouverte.etat.curseur, PLANCHER);
  });

  test("⚠️  une validation : deux bornes, lues chacune dans SA colonne ; à la borne, seul ce qui est déjà validé est connu", async () => {
    const f = frappe({
      "Sales Invoice": [
        { name: "A", docstatus: 1, is_return: 0, creation: F("09:00", "2026-09-01"), modified: F("13:00") }, // la dernière MODIFIÉE
        { name: "B", docstatus: 1, is_return: 0, creation: F("10:00"), modified: F("10:00") }, //              validée, à la borne de création
        { name: "C", docstatus: 0, is_return: 0, creation: F("10:00"), modified: F("12:00") }, //              brouillon, à la même borne
        { name: "D", docstatus: 2, is_return: 0, creation: F("10:00"), modified: F("10:30") }, //              annulée, à la même borne
      ],
    });
    const a = await amorcer("facture_emise", f.lire);
    assert.deepEqual(a.etat, { curseur: F("13:00"), actifDepuis: F("10:00") });
    // B et D ne seront jamais annoncées ; C le sera le jour où elle sera validée.
    assert.deepEqual(a.connues.map((c) => c.occurrence).sort(), ["B", "D"]);
  });

  test("Frappe injoignable à l'amorçage : rien n'est posé, et la passe suivante recommence", async () => {
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] }, { "CRM Lead": [piste(1, F("09:00"))] });
    m.frappe.panne("CRM Lead");
    assert.equal((await m.passe("14:00")).erreurs, 1);
    assert.equal(m.curseurs.size, 0, "aucun curseur n'est posé sur une lecture ratée");

    m.frappe.panne(null);
    assert.equal((await m.passe("14:02")).erreurs, 0);
    assert.equal(m.curseurs.get("piste_creee")?.curseur, F("09:00"));
    assert.equal(m.reseau.partis.length, 0, "et la piste qui existait n'est pas annoncée pour autant");
  });
});

describe("la relève, lot par lot", () => {
  test("un lot plein annonce qu'il en reste ; un lot plein dont le curseur n'avance pas s'arrête", async () => {
    const f = frappe({ "CRM Lead": Array.from({ length: LOT + 5 }, (_, i) => piste(i, `2026-10-06 14:01:00.${String(i).padStart(6, "0")}`)) });
    const premier = await detecter("piste_creee", f.lire, { curseur: "2026-10-06 14:00:00", actifDepuis: "2026-10-06 14:00:00" });
    assert.equal(premier.reperages.length, LOT);
    assert.equal(premier.encore, true);
    const second = await detecter("piste_creee", f.lire, { curseur: premier.curseur, actifDepuis: "2026-10-06 14:00:00" });
    assert.equal(second.reperages.length, 6, "la dernière du premier lot revient, la mémoire des occurrences l'écartera");
    assert.equal(second.encore, false);

  });

  test("⚠️  plus d'un lot de fiches au MÊME instant : toutes sont lues, et la relève ne reste pas coincée dessus", async () => {
    // Le cas qui tuait un événement pour toujours : la même première page
    // revenait à chaque relève, le curseur n'avançait plus, et rien de ce qui
    // suivait n'était jamais annoncé.
    const INSTANT = "2026-10-06 14:01:00.000000";
    const f = frappe({ "CRM Lead": Array.from({ length: 2 * LOT + 30 }, (_, i) => piste(i, INSTANT)) });
    const d = await detecter("piste_creee", f.lire, { curseur: INSTANT, actifDepuis: INSTANT });
    assert.equal(d.reperages.length, 2 * LOT + 30, "aucune n'est sautée");
    assert.equal(new Set(d.reperages.map((r) => r.occurrence)).size, 2 * LOT + 30, "ni lue deux fois");
    assert.equal(d.encore, false);

    // Et de bout en bout : 230 pistes importées à la même microseconde, puis une autre.
    const m = monde({ canaux: [{ id: "ventes", genre: "slack", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 0; i < 230; i++) m.frappe.ajouter("CRM Lead", piste(i, INSTANT));
    assert.deepEqual(await m.passe("14:02"), { reperes: 230, envoyes: 230, echecs: 0, coupes: 0, erreurs: 0 });
    assert.match(m.reseau.textes("ventes")[0], /^🆕 \*230 nouvelles pistes\*/);
    assert.equal((await m.passe("14:04")).reperes, 0);

    m.frappe.ajouter("CRM Lead", piste(999, F("14:05")));
    assert.deepEqual(await m.passe("14:06"), { reperes: 1, envoyes: 1, echecs: 0, coupes: 0, erreurs: 0 }, "la suivante est bien annoncée");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// WhatsApp dans la passe
// ═════════════════════════════════════════════════════════════════════════════

/** Un Meta de poche, vu de la passe : ce qui lui est demandé, et ce qu'il répondra. */
function telephone() {
  const demandes: Array<{ canalId: string; annonce: AnnonceWhatsApp; nature: string }> = [];
  const prevus: VerdictWhatsApp[] = [];
  const envoyer: EnvoyerWhatsApp = async (canal, annonce, nature) => {
    demandes.push({ canalId: canal.id, annonce, nature });
    return prevus.shift() ?? { succes: true, detail: "WhatsApp a accepté le message.", definitif: false, attendreS: null, origine: "destinataire", code: null, wamid: `wamid.${demandes.length}` };
  };
  return { envoyer, demandes, repondra: (...suite: VerdictWhatsApp[]) => void prevus.push(...suite) };
}

/** Un monde où des téléphones sont prévenus par WhatsApp. */
function mondeAvecTelephones(o: Parameters<typeof base>[0], tables: Record<string, Ligne[]> = {}) {
  const m = monde(o, tables);
  const t = telephone();
  m.moyens.whatsapp = t.envoyer;
  return { ...m, telephone: t };
}

describe("WhatsApp : un téléphone reçoit UN message par événement et par passe", () => {
  test("une piste : dite en entier, avec le lien de sa fiche — et notée comme un envoi réussi", async () => {
    const m = mondeAvecTelephones({ canaux: [{ id: "marc", genre: "whatsapp", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    assert.deepEqual(await m.passe("14:02"), { reperes: 1, envoyes: 1, echecs: 0, coupes: 0, erreurs: 0 });
    assert.deepEqual(m.telephone.demandes, [
      {
        canalId: "marc",
        annonce: { espace: "Atelier Durand", resume: "🆕 Nouvelle piste — Piste 1 · Société 1", lien: "https://atelier.node-os.fr/crm/pistes/L-1" },
        nature: "evenement",
      },
    ]);
    assert.deepEqual(m.envois.map((e) => e.etat), ["envoye"]);
    assert.equal(m.reseau.partis.length, 0, "rien ne part vers une adresse : un téléphone n'en a pas");
    assert.equal(m.signalements.length, 0);
  });

  test("⚠️  trois cents pistes importées font UN message, pas trois cents — Meta facture chacun", async () => {
    const m = mondeAvecTelephones({ canaux: [{ id: "marc", genre: "whatsapp", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    for (let i = 1; i <= 300; i++) m.frappe.ajouter("CRM Lead", piste(i, F("14:01")));
    const bilan = await m.passe("14:02");
    assert.equal(bilan.envoyes, 300);
    assert.equal(m.telephone.demandes.length, 1);
    assert.match(m.telephone.demandes[0].annonce.resume, /^🆕 300 nouvelles pistes — .* et 297 autres$/);
    assert.equal(m.telephone.demandes[0].annonce.lien, "https://atelier.node-os.fr/crm/pistes", "le lien de la liste");
    // Et rien de plus aux passes suivantes.
    await m.passe("14:04");
    assert.equal(m.telephone.demandes.length, 1);
  });

  test("un téléphone et un salon abonnés au même événement reçoivent chacun le leur", async () => {
    const m = mondeAvecTelephones({
      canaux: [
        { id: "marc", genre: "whatsapp", evenements: ["piste_creee"] },
        { id: "ventes", genre: "slack", evenements: ["piste_creee"] },
      ],
    });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    assert.equal((await m.passe("14:02")).envoyes, 2);
    assert.equal(m.telephone.demandes.length, 1);
    assert.equal(m.reseau.vers("ventes").length, 1);
  });

  test("l'essai d'un téléphone part par le même chemin, marqué « essai »", async () => {
    const t = telephone();
    const verdict = await essayerWhatsApp(t.envoyer, { id: "marc", adresse: "{}", evenements: ["piste_creee", "paiement_recu"] }, { espace: "Atelier Durand", lienDe: (c) => `https://atelier.node-os.fr${c}` });
    assert.equal(verdict.succes, true);
    assert.deepEqual(t.demandes, [
      {
        canalId: "marc",
        annonce: { espace: "Atelier Durand", resume: "✅ ceci est un essai. Vous recevrez ici : nouvelle piste, paiement reçu.", lien: "https://atelier.node-os.fr/ia/connecteurs" },
        nature: "essai",
      },
    ]);
  });
});

describe("⚠️  WhatsApp : un refus de NOTRE compte chez Meta n'est jamais compté contre un téléphone", () => {
  const trois = () =>
    mondeAvecTelephones({
      canaux: [
        { id: "marc", genre: "whatsapp", evenements: ["piste_creee"] },
        { id: "lea", genre: "whatsapp", evenements: ["piste_creee"] },
        { id: "tom", genre: "whatsapp", evenements: ["piste_creee"] },
        { id: "ventes", genre: "slack", evenements: ["piste_creee"] },
      ],
    });

  test("un jeton expiré : UNE demande à Meta pour trois téléphones, UNE erreur de chez nous, et le salon reçoit quand même", async () => {
    const m = trois();
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.telephone.repondra(jugerErreur(190));
    const bilan = await m.passe("14:02");
    assert.deepEqual(bilan, { reperes: 1, envoyes: 1, echecs: 3, coupes: 0, erreurs: 1 });
    assert.equal(m.telephone.demandes.length, 1, "le refus vaut pour tous : on ne le redemande pas trois fois");
    assert.equal(m.reseau.vers("ventes").length, 1);
    // Aucun des trois téléphones n'a un échec à son compteur.
    for (const id of ["marc", "lea", "tom"]) assert.equal(m.canaux.get(id)?.echecsDeSuite, 0, id);
    // Mais chacun le DIT sur l'écran : taire un message qui n'est pas parti serait mentir.
    assert.deepEqual(m.signalements.map((x) => x.canalId).sort(), ["lea", "marc", "tom"]);
    assert.match(m.signalements[0].detail, /suspendu de notre côté \(code 190\)/);
    // Les envois restent à faire, avec une tentative comptée.
    assert.deepEqual(m.envois.filter((e) => e.canalId !== "ventes").map((e) => [e.etat, e.tentatives]), [["attente", 1], ["attente", 1], ["attente", 1]]);
  });

  test("⚠️  une panne ne vaut que pour SA passe : dès que Meta répond de nouveau, tout repart", async () => {
    const m = trois();
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.telephone.repondra(jugerErreur(190));
    await m.passe("14:02");
    assert.equal(m.telephone.demandes.length, 1);
    // Deux minutes plus tard, le jeton est remis : la passe redemande à Meta, pour CHACUN des trois téléphones.
    const bilan = await m.passe("14:05");
    assert.deepEqual(bilan, { reperes: 0, envoyes: 3, echecs: 0, coupes: 0, erreurs: 0 });
    assert.equal(m.telephone.demandes.length, 4, "une panne constatée à 14:02 n'est pas gardée pour 14:05");
    assert.deepEqual(m.envois.filter((e) => e.canalId !== "ventes").map((e) => [e.etat, e.tentatives]), [["envoye", 2], ["envoye", 2], ["envoye", 2]]);
  });

  test("la panne dure : trois reprises, puis l'annonce est abandonnée — et PERSONNE n'est coupé, même après des jours", async () => {
    const m = trois();
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    const panne = () => m.telephone.repondra(jugerErreur(131042));
    panne();
    await m.passe("14:02");
    panne();
    await m.passe("14:05"); // +2 min : première reprise
    panne();
    await m.passe("14:16"); // +10 min : deuxième
    panne();
    await m.passe("14:37"); // +20 min : troisième, puis on renonce
    assert.deepEqual(m.envois.filter((e) => e.canalId === "marc").map((e) => [e.etat, e.tentatives]), [["abandonne", 4]]);
    // Deux semaines de panne, une piste par jour : aucun téléphone n'est coupé d'office.
    for (let jour = 7; jour <= 20; jour++) {
      const date = `2026-10-${String(jour).padStart(2, "0")}`;
      m.frappe.ajouter("CRM Lead", piste(100 + jour, F("09:00", date)));
      for (const heure of ["09:01", "09:04", "09:15", "09:36"]) {
        panne();
        await m.passe(heure, date);
      }
    }
    for (const id of ["marc", "lea", "tom"]) {
      assert.equal(m.canaux.get(id)?.actif, true, `${id} : une panne de chez nous ne désinscrit personne`);
      assert.equal(m.canaux.get(id)?.echecsDeSuite, 0, id);
    }
  });

  test("le plafond du mois : ce qui attendait est abandonné tout de suite, sans erreur de chez nous", async () => {
    const m = mondeAvecTelephones({ canaux: [{ id: "marc", genre: "whatsapp", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.telephone.repondra(jugerLimite("Le plafond de 300 messages WhatsApp par mois est atteint pour votre espace."));
    assert.deepEqual(await m.passe("14:02"), { reperes: 1, envoyes: 0, echecs: 1, coupes: 0, erreurs: 0 });
    assert.deepEqual(m.envois.map((e) => [e.etat, e.detail]), [["abandonne", "Le plafond de 300 messages WhatsApp par mois est atteint pour votre espace."]]);
    assert.equal(m.canaux.get("marc")?.echecsDeSuite, 0);
    assert.equal(m.signalements.length, 1);
    // Une limite ne vaut pas pour les autres passes : la suivante redemande.
    m.frappe.ajouter("CRM Lead", piste(2, F("14:03")));
    assert.equal((await m.passe("14:04")).envoyes, 1);
  });

  test("sans WhatsApp branché sur le serveur : rien ne part, et ce qui attendait est abandonné", async () => {
    const m = monde({ canaux: [{ id: "marc", genre: "whatsapp", evenements: ["piste_creee"] }] });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    assert.deepEqual(await m.passe("14:02"), { reperes: 1, envoyes: 0, echecs: 1, coupes: 0, erreurs: 0 });
    assert.deepEqual(m.envois.map((e) => e.etat), ["abandonne"]);
    assert.equal(m.reseau.partis.length, 0, "⚠️  jamais vers l'« adresse » du canal : ce n'en est pas une");
  });
});

describe("WhatsApp : ce qui tient à CE téléphone est compté, comme pour un salon", () => {
  test("un numéro qui n'est plus sur WhatsApp : compté, retenté, sans erreur de chez nous", async () => {
    const m = mondeAvecTelephones({
      canaux: [
        { id: "marc", genre: "whatsapp", evenements: ["piste_creee"] },
        { id: "lea", genre: "whatsapp", evenements: ["piste_creee"] },
      ],
    });
    await m.passe("14:00");
    m.frappe.ajouter("CRM Lead", piste(1, F("14:01")));
    m.telephone.repondra(jugerErreur(131026));
    assert.deepEqual(await m.passe("14:02"), { reperes: 1, envoyes: 1, echecs: 1, coupes: 0, erreurs: 0 });
    assert.equal(m.canaux.get("marc")?.echecsDeSuite, 1);
    assert.equal(m.canaux.get("lea")?.echecsDeSuite, 0, "l'autre téléphone a bien reçu : le refus ne vaut que pour celui-ci");
    assert.equal(m.telephone.demandes.length, 2);
    assert.equal(m.signalements.length, 0);
  });

  test("douze refus de suite et trois jours sans un message remis : le téléphone est coupé d'office", async () => {
    const m = mondeAvecTelephones({ canaux: [{ id: "marc", genre: "whatsapp", evenements: ["piste_creee"], creeLe: A("09:00", "2026-10-01") }] });
    await m.passe("14:00");
    for (let i = 1; i <= 12; i++) {
      m.frappe.ajouter("CRM Lead", piste(i, F(`15:${String(i).padStart(2, "0")}`)));
      m.telephone.repondra(jugerErreur(131026));
      await m.passe(`15:${String(i + 1).padStart(2, "0")}`);
    }
    assert.equal(m.canaux.get("marc")?.actif, false);
    assert.match(m.canaux.get("marc")?.coupeMotif ?? "", /^Plus aucune réponse depuis trois jours/);
  });
});
