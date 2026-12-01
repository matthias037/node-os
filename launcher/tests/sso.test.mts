import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { departSurLeBonHote } from "@/lib/request-origin";
import { messageSso } from "@/lib/auth/messages-sso";

/**
 * Connexion par fournisseur — les deux règles qui décident si elle aboutit.
 *
 * ⚠️  Le défaut corrigé le 7 septembre 2026 : le départ depuis un sous-domaine
 *     posait le cookie d'état sur le mauvais hôte, le retour était refusé, et
 *     RIEN ne le disait. Le bouton semblait inerte.
 */

const requete = (hote: string) => ({
  headers: new Headers({ "x-forwarded-host": hote }),
  nextUrl: new URL(`https://${hote}/api/auth/google/start`),
});

describe("le départ se fait sur l'hôte du retour", () => {
  test("depuis un sous-domaine de client, on repart du domaine principal", () => {
    assert.equal(
      departSurLeBonHote(requete("client.node-os.fr"), "https://node-os.fr"),
      "node-os.fr",
    );
  });

  test("depuis le domaine principal, rien à faire", () => {
    assert.equal(departSurLeBonHote(requete("node-os.fr"), "https://node-os.fr"), null);
  });

  test("sans adresse de retour exploitable, on ne redirige pas", () => {
    assert.equal(departSurLeBonHote(requete("localhost:3000"), "pas-une-url"), null);
  });

  test("le port compte : deux hôtes qui ne diffèrent que par lui sont distincts", () => {
    assert.equal(
      departSurLeBonHote(requete("node-os.fr:8443"), "https://node-os.fr"),
      "node-os.fr",
    );
  });
});

describe("les motifs de refus sont dits à l'utilisateur", () => {
  test("chaque motif produit par le retour a son message", () => {
    for (const motif of [
      "compte_inconnu",
      "session_impossible",
      "google_email_non_verifie",
      "google_etat_invalide",
      "google_reponse_invalide",
      "google_echange_impossible",
      "google_indisponible",
    ]) {
      const m = messageSso(motif);
      assert.ok(m && m.length > 30, `${motif} : message absent ou trop court`);
    }
  });

  test("⚠️  « compte inconnu » ne confirme jamais qu'une adresse est inscrite", () => {
    const m = messageSso("compte_inconnu")!;
    assert.ok(!/n'existe pas|aucun compte|pas inscrit|introuvable/i.test(m), m);
  });

  test("un motif inventé n'affiche rien", () => {
    assert.equal(messageSso("bricolé-dans-l-url"), null);
    assert.equal(messageSso(undefined), null);
  });
});
