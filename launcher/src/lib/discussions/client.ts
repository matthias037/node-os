import type { MessagePasserelle } from "@/lib/discussions/passerelle";

/**
 * Le côté navigateur de NØDE Discussions : les appels à l'API et la connexion
 * à la passerelle.
 *
 * `import type` seulement depuis les modules serveur : il est effacé à la
 * compilation, rien du dépôt ni de la connexion PostgreSQL n'atteint le
 * navigateur.
 */

export class ErreurAppel extends Error {
  readonly statut: number;

  constructor(statut: number, message: string) {
    super(message);
    this.name = "ErreurAppel";
    this.statut = statut;
  }
}

export async function appeler<T>(
  url: string,
  options: { method?: string; corps?: unknown } = {},
): Promise<T> {
  const reponse = await fetch(url, {
    method: options.method ?? "GET",
    cache: "no-store",
    headers: options.corps === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.corps === undefined ? undefined : JSON.stringify(options.corps),
  });

  if (reponse.status === 401) {
    window.location.assign("/login");
    throw new ErreurAppel(401, "Votre session a expiré.");
  }

  const donnees: unknown = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    const message = (donnees as { message?: unknown } | null)?.message;
    throw new ErreurAppel(
      reponse.status,
      typeof message === "string" ? message : `Le serveur a répondu ${reponse.status}.`,
    );
  }
  return donnees as T;
}

export type EtatConnexion = "connexion" | "en_direct" | "reconnexion";

export interface OptionsPasserelle {
  /** Le numéro à reprendre. Attendu à chaque tentative : il bouge. */
  depuis: () => Promise<number>;
  surMessage: (message: MessagePasserelle) => void;
  surEtat: (etat: EtatConnexion) => void;
}

/**
 * Ouvre la passerelle et la TIENT ouverte : reconnexion après coupure, recul
 * progressif si le serveur ne répond pas, et surveillance du battement.
 *
 * ⚠️  LA SURVEILLANCE N'EST PAS UN LUXE. Une connexion coupée proprement se
 *     voit ; une connexion morte en silence — Wi-Fi perdu, portable en veille,
 *     proxy qui oublie la session — ne lève rien, jamais. Sans battement reçu
 *     depuis deux fois et demie son intervalle, on la considère morte et on la
 *     rouvre. C'est le rôle du battement de Discord, inversé : ici c'est le
 *     serveur qui l'envoie, puisque le client n'écrit rien sur ce canal.
 *
 * Rend la fonction qui arrête tout.
 */
export function ouvrirPasserelle(options: OptionsPasserelle): () => void {
  let arrete = false;
  let controleur: AbortController | null = null;
  let surveillance: ReturnType<typeof setTimeout> | null = null;
  let tentatives = 0;
  let battementMs = 25_000;

  const armerSurveillance = () => {
    if (surveillance) clearTimeout(surveillance);
    surveillance = setTimeout(() => controleur?.abort(), battementMs * 2.5);
  };

  const boucle = async () => {
    while (!arrete) {
      options.surEtat(tentatives === 0 ? "connexion" : "reconnexion");
      controleur = new AbortController();

      try {
        const depuis = await options.depuis();
        const reponse = await fetch(`/api/discussions/passerelle?depuis=${depuis}`, {
          cache: "no-store",
          signal: controleur.signal,
        });

        if (reponse.status === 401) {
          arrete = true;
          window.location.assign("/login");
          break;
        }
        // Hors forfait : insister ne changerait rien.
        if (reponse.status === 403) {
          arrete = true;
          break;
        }
        if (!reponse.ok || !reponse.body) throw new Error(`passerelle ${reponse.status}`);

        const lecteur = reponse.body.getReader();
        const decodeur = new TextDecoder();
        let tampon = "";
        armerSurveillance();

        for (;;) {
          const { done, value } = await lecteur.read();
          if (done) break;
          armerSurveillance();
          tampon += decodeur.decode(value, { stream: true });

          // Seulement les lignes ENTIÈRES : un objet coupé entre deux paquets
          // réseau est illisible, et le jeter perdrait un événement.
          const lignes = tampon.split("\n");
          tampon = lignes.pop() ?? "";

          for (const ligne of lignes) {
            if (!ligne.trim()) continue;
            let message: MessagePasserelle;
            try {
              message = JSON.parse(ligne) as MessagePasserelle;
            } catch {
              continue;
            }
            if (message.op === "bonjour") {
              battementMs = message.battementMs;
              armerSurveillance();
            }
            if (message.op === "pret") {
              tentatives = 0;
              options.surEtat("en_direct");
            }
            options.surMessage(message);
          }
        }
      } catch {
        // Coupure, surveillance échue ou serveur indisponible : on retente.
      }

      if (surveillance) clearTimeout(surveillance);
      if (arrete) break;

      tentatives += 1;
      options.surEtat("reconnexion");
      // Recul progressif, plafonné, avec un aléa : après une panne, cent
      // navigateurs ne doivent pas revenir dans la même milliseconde.
      const delai = Math.min(30_000, 500 * 2 ** Math.min(tentatives, 6)) * (0.8 + Math.random() * 0.4);
      await new Promise((resolve) => setTimeout(resolve, delai));
    }
  };

  void boucle();

  return () => {
    arrete = true;
    controleur?.abort();
    if (surveillance) clearTimeout(surveillance);
  };
}
