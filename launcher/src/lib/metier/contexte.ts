"use client";

import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

import type { MetierId } from "@/config/metiers";

/**
 * Le métier de l'entreprise, tel que les écrans de l'ERP le lisent.
 *
 * Le gabarit de l'ERP le lit en base, côté SERVEUR, et le dépose ici : la
 * barre latérale, le tableau de bord, les listes et les formulaires sont des
 * composants du navigateur, qui ne peuvent pas interroger la base.
 *
 * ⚠️  Hors du gabarit de l'ERP — dans le CRM, le RH, les projets, qui
 *     partagent les mêmes listes et formulaires — la valeur par défaut
 *     s'applique : aucun métier, aucun mot changé. C'est voulu : seuls les
 *     écrans de l'ERP ont des mots de métier.
 *
 * ⚠️  Écrit SANS balise (`createElement`), dans un fichier `.ts` : il est lu
 *     par `lib/erp/champs-maison.ts`, que les essais chargent hors de Next —
 *     où un fichier à balises ne se charge pas.
 */
export interface ContexteDeMetier {
  /** Le métier réglé ; `null` tant que l'entreprise n'a rien choisi. */
  metier: MetierId | null;
  /** Les écrans que l'interface ne propose pas ici, toutes causes confondues (`erp/devis`). */
  retires: readonly string[];
  /** C'est le Dirigeant qui regarde : lui seul peut régler le métier. */
  dirigeant: boolean;
}

const SANS_METIER: ContexteDeMetier = { metier: null, retires: [], dirigeant: false };

const Contexte = createContext<ContexteDeMetier>(SANS_METIER);

export function FournisseurDeMetier({ metier, retires, dirigeant, children }: ContexteDeMetier & { children: ReactNode }) {
  // Une même référence tant que rien ne change : les écrans qui la lisent ne
  // se redessinent pas à chaque rendu du gabarit.
  const cle = retires.join("|");
  const valeur = useMemo<ContexteDeMetier>(
    () => ({ metier, retires: cle === "" ? [] : cle.split("|"), dirigeant }),
    [metier, cle, dirigeant],
  );
  return createElement(Contexte.Provider, { value: valeur }, children);
}

export function useMetier(): ContexteDeMetier {
  return useContext(Contexte);
}
