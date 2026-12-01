import { donneesVides, echapper, gabarit, nomDeFichier, type CategorieDocument } from "@/lib/erp/documents";
import {
  CONTROLES_AVANT_LIVRAISON,
  GENRES_A_HEURES,
  LIBELLES_HOMOLOGATION,
  LIBELLES_NATURE,
  NATURES,
  chargeUtile,
  chiffrer,
  montantPiece,
  nomDuVehicule,
  repartition,
  titreDuDossier,
  type DossierCarrosserie,
  type NatureDeDossier,
  type Taux,
} from "@/lib/erp/carrosserie";

/**
 * Les documents à SIGNER d'un dossier de carrosserie (17/10/2026) :
 *
 *   ORDRE DE RÉPARATION   ce que le client fait faire, à quel prix — signé
 *                         « bon pour accord » avant de toucher au véhicule ;
 *   CESSION DE CRÉANCE    le client cède à l'atelier ce que l'assureur lui
 *                         doit : l'assureur paie l'atelier directement ;
 *   PV DE RESTITUTION     le véhicule rendu, son kilométrage, les réserves.
 *
 * Même gabarit que les modèles de l'ERP (`documents.ts › gabarit`) : en-tête de
 * l'entreprise, style en ligne, tout ce qui vient d'une saisie échappé.
 *
 * ⚠️  Des MODÈLES TYPES, pas des actes rédigés par un juriste : l'écran le dit,
 *     et invite à les faire relire avant le premier usage.
 *
 * PUR : ni réseau ni navigateur.
 */

export type DocumentDeCarrosserie =
  | "ordre-reparation"
  | "cession-creance"
  | "pv-restitution"
  | "pv-pesee"
  | "certificat-carrossier"
  | "declaration-ce"
  | "pv-livraison";

/**
 * Les documents d'un dossier, et la nature de dossier qui les propose. Ceux de
 * la FABRICATION (17/10/2026, carrosserie industrielle) suivent la livraison
 * d'une carrosserie neuve : la pesée, le certificat du carrossier, la
 * déclaration CE de l'équipement, le PV de livraison.
 */
export const DOCUMENTS_DE_CARROSSERIE: readonly { id: DocumentDeCarrosserie; libelle: string; description: string; categorie: CategorieDocument; nature: NatureDeDossier }[] = [
  {
    id: "ordre-reparation",
    libelle: "Ordre de réparation",
    description: "Les travaux et leur prix, à faire signer avant de commencer.",
    categorie: "ordre-reparation",
    nature: "reparation",
  },
  {
    id: "cession-creance",
    libelle: "Cession de créance",
    description: "L'assureur paie l'atelier directement ; le client règle la franchise.",
    categorie: "cession-creance",
    nature: "reparation",
  },
  {
    id: "pv-restitution",
    libelle: "PV de restitution",
    description: "Le véhicule rendu : date, compteur, réserves, signatures.",
    categorie: "pv-restitution",
    nature: "reparation",
  },
  {
    id: "pv-pesee",
    libelle: "PV de pesée",
    description: "PTAC, tare pesée et charge utile du véhicule carrossé.",
    categorie: "pv-pesee",
    nature: "fabrication",
  },
  {
    id: "certificat-carrossier",
    libelle: "Certificat du carrossier",
    description: "La carrosserie, son n° de série, le châssis, l'homologation.",
    categorie: "certificat-conformite",
    nature: "fabrication",
  },
  {
    id: "declaration-ce",
    libelle: "Déclaration CE",
    description: "Pour l'équipement (benne, hayon, grue) : le fabricant s'engage.",
    categorie: "declaration-ce",
    nature: "fabrication",
  },
  {
    id: "pv-livraison",
    libelle: "PV de livraison",
    description: "Remise au client : contrôles, documents remis, réserves.",
    categorie: "pv-livraison",
    nature: "fabrication",
  },
];

export function documentsDeLaNature(nature: NatureDeDossier) {
  return DOCUMENTS_DE_CARROSSERIE.filter((x) => x.nature === nature);
}

export interface ContexteDocument {
  entreprise: string;
  client: string;
  /** Le nom du dossier chez ERPNext (« PROJ-0007 »). */
  reference: string;
  /** Aujourd'hui, `AAAA-MM-JJ`. */
  aujourdhui: string;
}

function jour(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : "";
}

function euros(n: number): string {
  return `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function km(n: number | null): string {
  return n === null ? "" : `${n.toLocaleString("fr-FR")} km`;
}

function heures(n: number | null): string {
  return n === null ? "" : `${n.toLocaleString("fr-FR")} h`;
}

function kg(n: number | null): string {
  return n === null ? "" : `${n.toLocaleString("fr-FR")} kg`;
}

function lignesVehicule(d: DossierCarrosserie): [string, string][] {
  const v = d.vehicule;
  return [
    ["Véhicule", [v.marque, v.modele].filter(Boolean).join(" ")],
    ["Immatriculation", v.immatriculation],
    ["N° de série (VIN)", v.vin],
    ["Couleur / code peinture", [v.couleur, v.codePeinture].filter(Boolean).join(" · ")],
    ["Kilométrage à l'arrivée", km(v.kilometrage)],
    ["Compteur d'heures à l'arrivée", GENRES_A_HEURES.includes(v.genre) ? heures(v.heures) : ""],
    ["Arrivé le", jour(d.recuLe)],
  ];
}

function lignesChassis(d: DossierCarrosserie): [string, string][] {
  const v = d.vehicule;
  return [
    ["Châssis", [v.marque, v.modele].filter(Boolean).join(" ")],
    ["N° de série du châssis (VIN)", v.vin],
    ["Immatriculation", v.immatriculation],
    ["PTAC", kg(v.ptac)],
  ];
}

function lignesAssurance(d: DossierCarrosserie): [string, string][] {
  const a = d.assurance;
  if (!a.priseEnCharge) return [];
  return [
    ["Assureur", a.assureur],
    ["N° de contrat", a.contrat],
    ["N° de sinistre", a.sinistre],
    ["Date du sinistre", jour(a.dateSinistre)],
    ["Expert", a.expert],
    ["Franchise", a.franchise === null ? "" : euros(a.franchise)],
  ];
}

function signatures(gauche: string, droite: string): string {
  return `<div class="signature"><div><strong>${echapper(gauche)}</strong><br>Date et signature<div class="cadre"></div></div><div><strong>${echapper(droite)}</strong><br>Date et signature<div class="cadre"></div></div></div>`;
}

function base(c: ContexteDocument) {
  const d = donneesVides();
  d.entreprise = c.entreprise;
  d.date = jour(c.aujourdhui);
  d.reference = c.reference;
  return d;
}

export function rendreDocumentDeCarrosserie(id: DocumentDeCarrosserie, d: DossierCarrosserie, taux: Taux, c: ContexteDocument): string {
  const meta = base(c);
  const { page, grille, paragraphes } = gabarit;

  switch (id) {
    case "ordre-reparation": {
      const ch = chiffrer(d.chocs, taux);
      const travaux = d.chocs
        .map((choc) => {
          const pieces = choc.pieces
            .filter((p) => p.libelle.trim() || p.prix > 0)
            .map(
              (p) =>
                `<tr><td>${echapper(p.libelle || p.reference)}${p.reference && p.libelle ? ` <span class="nc">réf. ${echapper(p.reference)}</span>` : ""}${p.reemploi ? ` <span class="nc">(réemploi)</span>` : ""}</td><td class="num">${echapper(String(p.quantite))}</td><td class="num">${echapper(euros(montantPiece(p)))}</td></tr>`,
            )
            .join("");
          const heures = NATURES.filter((n) => choc.heures[n] > 0)
            .map((n) => `<tr><td>${echapper(LIBELLES_NATURE[n].libelle)}</td><td class="num">${echapper(String(choc.heures[n]))} h</td><td class="num">${echapper(euros(choc.heures[n] * taux.heures[n]))}</td></tr>`)
            .join("");
          return `<tr><td colspan="3"><strong>${echapper(choc.zone)}</strong></td></tr>${pieces}${heures}`;
        })
        .join("");
      const tableau = travaux
        ? `<table><thead><tr><th>Travaux</th><th class="num">Qté / heures</th><th class="num">Montant HT</th></tr></thead><tbody>${travaux}${
            ch.ingredients.montant > 0 ? `<tr><td>Ingrédients peinture</td><td class="num">${echapper(String(ch.ingredients.heures))} h</td><td class="num">${echapper(euros(ch.ingredients.montant))}</td></tr>` : ""
          }</tbody></table>`
        : `<p class="nc">Aucun choc chiffré.</p>`;
      const totaux = grille([
        ["Total HT", euros(ch.totalHT)],
        [`TVA (${taux.tva} %)`, euros(ch.tva)],
        ["Total TTC estimé", euros(ch.totalTTC)],
      ]);
      return page(
        `Ordre de réparation ${c.reference}`,
        `<h1>Ordre de réparation</h1><p class="sous">${echapper(c.client)} — ${echapper(nomDuVehicule(d.vehicule))}</p>
${grille([["Client", c.client], ...lignesVehicule(d), ["Restitution prévue", jour(d.restitutionPrevue)], ["Véhicule de prêt", d.vehiculeDePret]])}
${grille(lignesAssurance(d))}
${tableau}${totaux}
<p>Pièces de réemploi : le client a été informé qu'il peut opter pour des pièces issues de l'économie circulaire.<br>☐ Il accepte &nbsp;&nbsp; ☐ Il refuse</p>
<p>Le client autorise l'atelier à effectuer les travaux décrits ci-dessus et les essais nécessaires. Tout travail supplémentaire lui sera soumis avant d'être fait.</p>
${d.notes.trim() ? `<h3>Observations</h3>${paragraphes(d.notes)}` : ""}
${signatures("Le client — « bon pour accord »", `Pour ${c.entreprise || "l'atelier"}`)}`,
        meta,
      );
    }
    case "cession-creance": {
      const a = d.assurance;
      const ch = chiffrer(d.chocs, taux);
      const r = repartition(ch.totalTTC, a);
      return page(
        `Cession de créance ${c.reference}`,
        `<h1>Cession de créance</h1><p class="sous">Règlement direct des réparations par l'assureur</p>
${grille([["Cédant (client)", c.client], ["Cessionnaire (réparateur)", c.entreprise], ...lignesAssurance(d), ["Véhicule", nomDuVehicule(d.vehicule)]])}
${paragraphes(
  `Je soussigné(e) ${c.client || "…"}, propriétaire du véhicule ${d.vehicule.immatriculation || "…"}, cède à ${c.entreprise || "l'atelier"} la créance que je détiens sur ${a.assureur || "mon assureur"} au titre du sinistre n° ${a.sinistre || "…"}${a.dateSinistre ? ` du ${jour(a.dateSinistre)}` : ""}, pour le montant des réparations retenu par l'expert.\n\nJ'autorise ${a.assureur || "mon assureur"} à régler ce montant directement à ${c.entreprise || "l'atelier"}. La franchise contractuelle${a.franchise !== null ? ` de ${euros(a.franchise)}` : ""} et les sommes non prises en charge restent à ma charge.\n\nCette cession sera notifiée à l'assureur par le réparateur.`,
)}
${grille([
  ["Montant estimé des réparations (TTC)", euros(ch.totalTTC)],
  ["Part estimée de l'assureur", euros(r.assureur)],
  ["Part estimée du client", euros(r.client)],
])}
${signatures("Le client (cédant)", `Pour ${c.entreprise || "l'atelier"} (cessionnaire)`)}`,
        meta,
      );
    }
    case "pv-restitution": {
      const rest = d.restitution;
      const fait = d.chocs.map((choc) => choc.zone).filter(Boolean);
      return page(
        `PV de restitution ${c.reference}`,
        `<h1>Procès-verbal de restitution</h1><p class="sous">${echapper(nomDuVehicule(d.vehicule))}</p>
${grille([["Client", c.client], ...lignesVehicule(d), ["Rendu le", jour(rest?.le || c.aujourdhui)], ["Kilométrage au départ", km(rest?.kilometrage ?? null)], ["Compteur d'heures au départ", heures(rest?.heures ?? null)], ["Zones réparées", fait.join(", ")]])}
<h3>Réserves du client</h3>${rest?.reserves.trim() ? paragraphes(rest.reserves) : `<p class="nc">Aucune réserve.</p>`}
<p>Le client reconnaît avoir repris son véhicule après réparation, l'avoir examiné en présence de l'atelier, et l'accepter ${rest?.reserves.trim() ? "sous les réserves ci-dessus" : "sans réserve"}.</p>
${d.vehiculeDePret ? `<p>Véhicule de prêt rendu : ${echapper(d.vehiculeDePret)} ☐</p>` : ""}
${signatures("Le client", `Pour ${c.entreprise || "l'atelier"}`)}`,
        meta,
      );
    }
    case "pv-pesee": {
      const f = d.fabrication;
      const cu = chargeUtile(d.vehicule.ptac, f.tare);
      return page(
        `PV de pesée ${c.reference}`,
        `<h1>Procès-verbal de pesée</h1><p class="sous">${echapper(titreDuDossier(d))}</p>
${grille([["Client", c.client], ...lignesChassis(d), ["Carrosserie", f.designation], ["N° de série de la carrosserie", f.numeroSerie]])}
<table><thead><tr><th>Poids</th><th class="num">kg</th></tr></thead><tbody>
<tr><td>Poids total autorisé en charge (PTAC)</td><td class="num">${echapper(d.vehicule.ptac === null ? "—" : d.vehicule.ptac.toLocaleString("fr-FR"))}</td></tr>
<tr><td>Tare pesée (véhicule carrossé, en ordre de marche)</td><td class="num">${echapper(f.tare === null ? "—" : f.tare.toLocaleString("fr-FR"))}</td></tr>
<tr><td><strong>Charge utile</strong></td><td class="num"><strong>${echapper(cu === null ? "—" : cu.toLocaleString("fr-FR"))}</strong></td></tr>
</tbody></table>
${grille([["Pesé le", jour(f.peseLe || c.aujourdhui)]])}
${signatures("Pesé par", `Pour ${c.entreprise || "l'atelier"}`)}`,
        meta,
      );
    }
    case "certificat-carrossier": {
      const f = d.fabrication;
      return page(
        `Certificat du carrossier ${c.reference}`,
        `<h1>Certificat du carrossier</h1><p class="sous">${echapper(titreDuDossier(d))}</p>
${grille([
  ["Carrossier", c.entreprise],
  ["Client", c.client],
  ["Carrosserie", f.designation],
  ["N° de série de la carrosserie", f.numeroSerie],
  ...lignesChassis(d),
  ["Tare", kg(f.tare)],
  ["Charge utile", kg(chargeUtile(d.vehicule.ptac, f.tare))],
  ["Homologation", f.homologation ? LIBELLES_HOMOLOGATION[f.homologation] : ""],
  ["Référence", f.referenceHomologation],
])}
${paragraphes(
  `Nous certifions que la carrosserie désignée ci-dessus a été montée sur le châssis indiqué conformément à la commande du client, aux prescriptions de montage du constructeur du châssis et à la réglementation applicable à sa catégorie de véhicule.`,
)}
${signatures("Pour le carrossier", "Le client")}`,
        meta,
      );
    }
    case "declaration-ce": {
      const f = d.fabrication;
      return page(
        `Déclaration CE ${c.reference}`,
        `<h1>Déclaration CE de conformité</h1><p class="sous">Équipement de carrosserie</p>
${grille([
  ["Fabricant", c.entreprise],
  ["Désignation de l'équipement", f.designation],
  ["N° de série", f.numeroSerie],
  ["Année de fabrication", c.aujourdhui.slice(0, 4)],
  ["Monté sur le châssis", [d.vehicule.marque, d.vehicule.modele, d.vehicule.vin].filter(Boolean).join(" · ")],
])}
${paragraphes(
  `Le fabricant déclare que l'équipement désigné ci-dessus est conforme aux dispositions de la directive 2006/42/CE relative aux machines, et aux normes harmonisées appliquées citées ci-dessous.\n\nNormes appliquées : …\n\nPersonne autorisée à constituer le dossier technique : …`,
)}
${signatures("Fait à …, le …", `Pour ${c.entreprise || "le fabricant"}`)}`,
        meta,
      );
    }
    case "pv-livraison": {
      const f = d.fabrication;
      const rest = d.restitution;
      const faits = CONTROLES_AVANT_LIVRAISON.filter((x) => f.controles[x.id] === true).map((x) => x.libelle);
      return page(
        `PV de livraison ${c.reference}`,
        `<h1>Procès-verbal de livraison</h1><p class="sous">${echapper(titreDuDossier(d))}</p>
${grille([["Client", c.client], ["Carrosserie", f.designation], ["N° de série", f.numeroSerie], ...lignesChassis(d), ["Livré le", jour(rest?.le || c.aujourdhui)], ["Kilométrage", km(rest?.kilometrage ?? null)]])}
<h3>Contrôles avant livraison</h3>${faits.length > 0 ? `<ul>${faits.map((x) => `<li>${echapper(x)}</li>`).join("")}</ul>` : `<p class="nc">Aucun contrôle coché.</p>`}
<p>Documents remis : ☐ Notice d'utilisation &nbsp; ☐ Déclaration CE &nbsp; ☐ Certificat du carrossier &nbsp; ☐ PV de pesée &nbsp; ☐ Clés et télécommandes</p>
<p>☐ Le client a reçu une présentation du fonctionnement et des consignes de sécurité.</p>
<h3>Réserves du client</h3>${rest?.reserves.trim() ? paragraphes(rest.reserves) : `<p class="nc">Aucune réserve.</p>`}
${signatures("Le client", `Pour ${c.entreprise || "l'atelier"}`)}`,
        meta,
      );
    }
  }
}

export function nomDuDocumentDeCarrosserie(id: DocumentDeCarrosserie, d: DossierCarrosserie, aujourdhui: string): string {
  const libelle = DOCUMENTS_DE_CARROSSERIE.find((x) => x.id === id)?.libelle ?? "Document";
  const quoi = d.nature === "fabrication" ? d.fabrication.numeroSerie || d.vehicule.vin : d.vehicule.immatriculation || d.vehicule.vin;
  return nomDeFichier(`${libelle} ${quoi} ${jour(aujourdhui).replace(/\//g, "-")}`.replace(/\s+/g, " ").trim());
}
