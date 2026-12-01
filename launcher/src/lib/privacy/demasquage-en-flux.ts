/**
 * Démasquer une réponse qui arrive par morceaux.
 *
 * ── Le problème, et pourquoi il n'est pas théorique ─────────────────────────
 *
 * Hors flux, le démasquage est simple : la réponse entière est là, on remplace
 * `__PII_EMAIL_1__` par l'adresse réelle, c'est fini.
 *
 * En flux, le fournisseur découpe où il veut. Un jeton arrive couramment scindé :
 *
 *     morceau n   : « …écrivez à __PII_EM »
 *     morceau n+1 : « AIL_1__ pour confirmer. »
 *
 * Démasquer chaque morceau isolément ne trouve ni l'un ni l'autre : l'utilisateur
 * voit passer `__PII_EMAIL_1__` à l'écran, à la place de sa propre adresse. Ce
 * n'est pas une fuite — la valeur n'est jamais sortie — mais c'est un affichage
 * cassé, et sur la seule donnée à laquelle la personne tient.
 *
 * ── La règle ────────────────────────────────────────────────────────────────
 *
 * On RETIENT le plus long suffixe du texte qui soit un début possible de jeton,
 * et on livre tout ce qui précède. Le retard est d'au plus la longueur d'un
 * jeton — invisible à la lecture — et la fin de flux vide ce qui reste.
 *
 * ⚠️  La rétention se fonde sur les jetons RÉELLEMENT en table, pas sur une
 *     expression régulière devinée. Une première version coupait au dernier
 *     caractère pouvant amorcer un jeton : elle tranchait donc à l'INTÉRIEUR du
 *     jeton (sur le `_` final de `__PII_PHONE_1__`), livrait un début
 *     incomplet, et affichait le jeton brut. Six cas de test sur six.
 */

export class DemasqueurEnFlux {
  private retenu = "";

  /**
   * @param demasquer Fonction de démasquage du bouclier de CETTE requête.
   *                  Passée en paramètre plutôt qu'importée : le bouclier est à
   *                  état, et deux requêtes concurrentes n'ont pas la même table.
   * @param lireJetons Fournisseur des jetons, RELU à chaque morceau.
   *
   * ⚠️  Un fournisseur, et non une liste. Le bouclier continue de poser des
   *     jetons APRÈS la construction : le prompt système — qui porte les
   *     directives de la direction et les faits sur NØDE OS — n'est masqué
   *     qu'au moment de l'envoi. Une liste copiée à la construction ignorait
   *     donc ces jetons-là : rien n'était retenu pour eux, et une directive du
   *     type « signe les réponses avec contact@societe.fr » affichait
   *     `__PII_EMAIL_1__` en clair à l'écran. Exactement le défaut que cette
   *     classe existe pour empêcher, par la porte de derrière.
   */
  // Champs déclarés, et non propriétés de paramètre : Node exécute ce fichier
  // tel quel dans les tests, en retirant les types — et cette forme-là n'est
  // pas un type, elle ne se retire pas.
  private readonly demasquer: (texte: string) => string;
  private readonly lireJetons: () => readonly string[];

  constructor(
    demasquer: (texte: string) => string,
    lireJetons: () => readonly string[] = () => [],
  ) {
    this.demasquer = demasquer;
    this.lireJetons = lireJetons;
  }

  /** Les jetons du moment, du plus long au plus court. */
  private get jetons(): string[] {
    return [...this.lireJetons()].sort((a, b) => b.length - a.length);
  }

  /**
   * Absorbe un morceau, rend ce qui peut être affiché en toute sûreté.
   *
   * Peut rendre une chaîne vide : tout le morceau est alors en attente, et
   * l'appelant ne doit rien émettre.
   */
  public absorber(morceau: string): string {
    const texte = this.retenu + morceau;
    const aRetenir = this.longueurARetenir(texte);

    this.retenu = aRetenir > 0 ? texte.slice(texte.length - aRetenir) : "";
    const livrable = aRetenir > 0 ? texte.slice(0, texte.length - aRetenir) : texte;
    return livrable ? this.demasquer(livrable) : "";
  }

  /**
   * Fin de flux : livre ce qui restait.
   *
   * ⚠️  À appeler MÊME quand le flux s'interrompt en erreur. Sans cela, la fin
   *     de la réponse reste dans le tampon et n'est jamais affichée : la
   *     réponse paraît tronquée en plein mot, sans raison visible.
   */
  public vider(): string {
    const reste = this.retenu;
    this.retenu = "";
    return reste ? this.demasquer(reste) : "";
  }

  /**
   * Longueur du suffixe qui est un début STRICT d'un jeton connu.
   *
   * « Strict » importe : un jeton COMPLET en fin de texte n'a pas à être retenu,
   * il peut être démasqué tout de suite.
   */
  private longueurARetenir(texte: string): number {
    // ⚠️  D'ABORD le cas du jeton COMPLET en fin de texte. Il n'a rien à
    //     attendre : il se démasque tout de suite.
    //
    //     Sans ce test, la règle du plus long début se déclenchait sur son
    //     `__` final — qui est aussi le début de tout jeton — et retenait deux
    //     caractères EN COUPANT le jeton complet en deux. Le début livré ne
    //     correspondait alors à rien, et le jeton s'affichait brut. C'est ce
    //     que le découpage caractère par caractère a révélé.
    if (this.jetons.some((j) => texte.endsWith(j))) return 0;

    // Sinon : le plus long suffixe qui soit un début STRICT d'un jeton connu.
    let plusLong = 0;
    for (const jeton of this.jetons) {
      const maxi = Math.min(jeton.length - 1, texte.length);
      for (let n = maxi; n > plusLong; n--) {
        if (texte.endsWith(jeton.slice(0, n))) {
          plusLong = n;
          break;
        }
      }
    }
    return plusLong;
  }
}
