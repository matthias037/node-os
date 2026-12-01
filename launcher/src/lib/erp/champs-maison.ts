"use client";

import { useEffect, useMemo, useState } from "react";

import type { RessourceErp } from "@/config/erp";
import { useMetier } from "@/lib/metier/contexte";
import { ressourcePourLeMetier } from "@/lib/metier/mots";

/**
 * Les champs que NØDE OS ajoute à un doctype de Frappe sont-ils en place sur le
 * site de cette entreprise ?
 *
 * ── Pourquoi poser la question avant de lire ────────────────────────────────
 *
 * Demander à Frappe un champ que le site n'a pas fait échouer TOUTE la requête
 * (« Field not permitted in query », vérifié sur un vrai Frappe 15) : la liste
 * des pistes ne s'afficherait plus. Le serveur pose donc ces champs à la
 * première ouverture du CRM (`/api/crm/champs`), et l'écran attend sa réponse
 * avant de les demander.
 *
 * UNE demande par chargement de page, partagée : la liste, la fiche et la carte
 * ouvertes dans la même page attendent la même réponse.
 *
 * ⚠️  « Non » n'est pas une erreur à montrer. Sans ces champs, les écrans
 *     s'affichent comme avant — sans couleur ni adresse.
 */

const demandes = new Map<string, Promise<boolean>>();

/**
 * Le temps laissé au serveur pour répondre. La toute première ouverture du CRM
 * d'une entreprise CRÉE les champs chez Frappe, ce qui prend quelques
 * secondes ; au-delà, la liste ne doit pas rester sur son squelette — elle
 * s'affiche sans les champs, et la prochaine lecture reposera la question.
 */
const DELAI_MS = 6_000;

/** Les logiciels qui ont des champs maison, et la route qui les pose. */
const ROUTES: Record<string, string> = { crm: "/api/crm/champs", erp: "/api/erp/champs" };

export function champsMaisonPrets(base: string): Promise<boolean> {
  const route = ROUTES[base];
  if (!route) return Promise.resolve(true);
  let demande = demandes.get(base);
  if (!demande) {
    demande = fetch(route, { method: "POST", credentials: "include", cache: "no-store", signal: AbortSignal.timeout(DELAI_MS) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { pret?: unknown } | null) => d?.pret === true)
      .catch(() => false);
    demandes.set(base, demande);
    // Un « non » n'est pas gardé pour la page : la prochaine lecture reposera
    // la question — le site vient peut-être d'être réparé.
    void demande.then((pret) => {
      if (!pret) demandes.delete(base);
    });
  }
  return demande;
}

/**
 * La ressource telle qu'un site SANS les champs maison peut la servir : ni les
 * colonnes, ni les champs de formulaire, ni la couleur.
 *
 * Un champ de formulaire que Frappe ne connaît pas serait accepté puis ignoré :
 * la personne taperait une adresse qui ne serait enregistrée nulle part. Mieux
 * vaut ne pas le montrer.
 */
export function sansChampsMaison(ressource: RessourceErp): RessourceErp {
  const maison = new Set(ressource.champsMaison ?? []);
  if (maison.size === 0) return ressource;
  return {
    ...ressource,
    colonnes: ressource.colonnes.filter((c) => !maison.has(c.nom)),
    champs: ressource.champs.filter((c) => !maison.has(c.nom)),
    champsOptionnels: ressource.champsOptionnels?.filter((c) => !maison.has(c.nom)),
    champCouleur: ressource.champCouleur && maison.has(ressource.champCouleur) ? undefined : ressource.champCouleur,
    champsMaison: undefined,
  };
}

/**
 * La ressource à afficher sur CE site : entière si ses champs maison y sont,
 * sans eux sinon — et sans eux aussi le temps de le savoir.
 *
 * `connu` passe à vrai quand la réponse est arrivée : la liste l'attend pour
 * ne lire qu'une fois ; un formulaire, lui, s'affiche tout de suite et gagne
 * ses champs un instant plus tard.
 */
export function useRessourceDuSite(deBase: RessourceErp): { ressource: RessourceErp; connu: boolean } {
  // Les mots du métier de l'entreprise, posés AVANT tout le reste : la liste,
  // le formulaire et la fiche passent tous par ici, et lisent donc les mêmes.
  // Hors de l'ERP, il n'y a pas de métier : la ressource repart telle quelle.
  const { metier } = useMetier();
  const ressource = ressourcePourLeMetier(deBase, metier);
  const aVerifier = (ressource.champsMaison?.length ?? 0) > 0;
  const [prets, setPrets] = useState<{ pour: string; valeur: boolean } | null>(null);
  const cle = `${ressource.base}/${ressource.slug}`;

  useEffect(() => {
    if (!aVerifier) return;
    let vivant = true;
    void champsMaisonPrets(ressource.base).then((valeur) => {
      if (vivant) setPrets({ pour: cle, valeur });
    });
    return () => {
      vivant = false;
    };
  }, [aVerifier, ressource.base, cle]);

  // ⚠️  UNE référence par ressource, pas une par rendu : les écrans relisent
  //     leurs données quand la ressource CHANGE — une copie neuve à chaque
  //     rendu les ferait relire sans fin.
  const nue = useMemo(() => sansChampsMaison(ressource), [ressource]);

  if (!aVerifier) return { ressource, connu: true };
  const reponse = prets?.pour === cle ? prets.valeur : null;
  return { ressource: reponse === true ? ressource : nue, connu: reponse !== null };
}
