"use client";

import { useMemo } from "react";

import { LinkField } from "@/components/erp/link-field";
import { PanneauDocuments } from "@/components/erp/documents";
import { EcranCarrosserie, type ActionsCarrosserie } from "@/components/erp/carrosserie/ecran";
import { fabriqueSurChassis } from "@/config/metiers";
import { useMetier } from "@/lib/metier/contexte";
import { listerDocuments, verifierPermission } from "@/lib/erp/api";
import { documentsDe, joindreDocument } from "@/lib/erp/documents-api";
import {
  chargerParc,
  chargerTaux,
  creerDocumentDuDossier,
  devisDuChiffrage,
  enregistrerDossier,
  enregistrerTaux,
  etatDuDevis,
  etatDuDocument,
  factureDuDossier,
  ouvrirDossier,
} from "@/lib/erp/carrosserie-api";

/**
 * L'écran des dossiers de réparation, branché sur ERPNext : les actions de
 * `carrosserie-api.ts`, la recherche de client de l'ERP, le panneau commun des
 * documents.
 */

// Un client créé depuis le champ, comme sur un devis (`config/erp.ts › creerClient`) :
// un particulier, le plus souvent, chez un carrossier.
const CREER_CLIENT = {
  champNom: "customer_name",
  construire: (texte: string) => ({ customer_name: texte, customer_type: "Individual" }),
};

async function nomDuClient(code: string): Promise<string> {
  try {
    const [c] = await listerDocuments("Customer", { champs: ["customer_name"], filtres: { name: code }, limite: 1 });
    return String(c?.customer_name ?? code);
  } catch {
    return code;
  }
}

export function DossiersCarrosserie() {
  // Le carrossier industriel construit aussi sur châssis : deux natures de dossier.
  const { metier } = useMetier();
  const actions = useMemo<ActionsCarrosserie>(
    () => ({
      charger: chargerParc,
      chargerTaux,
      peutReglerTaux: () => verifierPermission("Company", "write"),
      enregistrerTaux,
      ouvrir: ouvrirDossier,
      enregistrer: enregistrerDossier,
      devis: devisDuChiffrage,
      etatDevis: etatDuDevis,
      etatDocument: etatDuDocument,
      facture: factureDuDossier,
      creerDocument: creerDocumentDuDossier,
      photos: (lu) => documentsDe("Project", lu.nom),
      joindre: async (lu, fichier, categorie) => {
        await joindreDocument(fichier, fichier.name, "Project", lu.nom, categorie);
      },
      champClient: ({ valeur, onChange, id }) => (
        <LinkField
          id={id}
          doctype="Customer"
          valeur={valeur}
          creation={CREER_CLIENT}
          placeholder="Nom du client…"
          onChange={(code) => {
            onChange(code, code);
            if (code) void nomDuClient(code).then((nom) => onChange(code, nom));
          }}
        />
      ),
      champLien: ({ doctype, valeur, onChange, id }) => (
        <LinkField id={id} doctype={doctype} valeur={valeur} placeholder={doctype === "Sales Order" ? "N° de commande…" : "N° d'ordre…"} onChange={onChange} />
      ),
      documents: (lu) => <PanneauDocuments doctype="Project" doc={{ name: lu.nom }} delay={2} />,
    }),
    [],
  );
  return <EcranCarrosserie actions={actions} fabrication={fabriqueSurChassis(metier)} />;
}
