/**
 * Ce que le rangement demande à un stockage — Google Drive, OneDrive — et rien
 * de plus. Le moteur (`rangement.ts`) ne connaît que ce contrat ; chaque
 * fournisseur le tient à sa façon (`lib/google-drive/drive.ts`,
 * `lib/microsoft365/onedrive.ts`).
 *
 * ── Quatre gestes ───────────────────────────────────────────────────────────
 *
 *   • `racine`    le dossier de NØDE OS chez la personne ;
 *   • `dossier`   un sous-dossier, créé s'il manque ;
 *   • `deposer`   un fichier, dans un dossier ;
 *   • `retrouver` un fichier déjà déposé, quand un dépôt a été interrompu avant
 *                 d'avoir pu être noté — pour ne pas le déposer deux fois.
 *
 * Aucun geste ne LIT un fichier ni n'en supprime : le rangement dépose, c'est
 * tout. Ce que la personne fait ensuite de ses fichiers ne nous regarde pas.
 *
 * ⚠️  Module sans dépendance : lu par les tests comme par le serveur.
 */

export interface Racine {
  /** L'identifiant du dossier chez le fournisseur. */
  id: string;
  /** L'adresse où la personne ouvre ce dossier, quand le fournisseur la donne. */
  lien: string | null;
}

export interface Stockage {
  /**
   * Le dossier de NØDE OS. `connue` : l'identifiant gardé de la dernière fois,
   * ou `null` la première. Lève `DossierAbsent` si la personne a supprimé ce
   * dossier depuis.
   */
  racine(connue: string | null): Promise<Racine>;
  /** Le sous-dossier `nom` de `parent`, créé s'il n'existe pas. Rend son identifiant. */
  dossier(parent: string, nom: string): Promise<string>;
  /** Dépose le fichier dans `parent`. Rend son identifiant chez le fournisseur. */
  deposer(o: { parent: string; nom: string; octets: Uint8Array; type: string; cle: string }): Promise<string>;
  /** L'identifiant du fichier déposé sous cette clé (ou ce nom), s'il y est. */
  retrouver(o: { parent: string; nom: string; cle: string }): Promise<string | null>;
}

/**
 * La personne a supprimé le dossier de NØDE OS (ou l'a mis à la corbeille).
 *
 * Le rangement s'ARRÊTE, et le dit : recréer le dossier d'office, c'est remettre
 * chez quelqu'un ce qu'il vient d'enlever.
 */
export class DossierAbsent extends Error {
  constructor() {
    super("Le dossier de rangement n'existe plus chez le fournisseur.");
    this.name = "DossierAbsent";
  }
}

/** Le stockage de la personne est plein : rien ne peut y entrer tant qu'elle n'a pas fait de place. */
export class StockagePlein extends Error {
  constructor() {
    super("Le stockage de la personne est plein.");
    this.name = "StockagePlein";
  }
}

/** Ce compte n'a pas de stockage : une licence Microsoft 365 sans OneDrive, par exemple. */
export class SansStockage extends Error {
  constructor() {
    super("Ce compte n'a pas de stockage où déposer.");
    this.name = "SansStockage";
  }
}
