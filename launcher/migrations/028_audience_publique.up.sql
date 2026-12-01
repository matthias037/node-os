-- ═══════════════════════════════════════════════════════════════════════════
-- Fréquentation des pages publiques — comptée par nous, sans personne d'autre
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Pourquoi ne pas se contenter de Google Analytics ────────────────────────
--
-- Google ne voit que les visiteurs qui ACCEPTENT les cookies. Tous ceux qui
-- refusent lui sont invisibles — et en Europe, ils sont nombreux. Un tableau de
-- bord alimenté par lui afficherait donc un chiffre systématiquement
-- sous-évalué, sans qu'on puisse savoir de combien. C'est la pire des erreurs de
-- mesure : celle qu'on ne peut pas corriger parce qu'on ne la voit pas.
--
-- Ce compteur-ci voit tout le monde.
--
-- ── Ce qui rend ce comptage licite sans bandeau ─────────────────────────────
--
-- La CNIL exempte de consentement la mesure d'audience STRICTEMENT interne. Les
-- conditions sont réunies ici, et elles ont dicté la forme de cette table :
--
--   • aucun identifiant de visiteur n'est stocké. Pas d'adresse IP, pas
--     d'empreinte, pas de jeton. Cette table ne contient QUE des compteurs :
--     il est impossible d'en extraire une personne, y compris pour nous ;
--   • aucun recoupement entre sites, aucune transmission à un tiers ;
--   • le seul témoin déposé chez le visiteur porte une DATE (« déjà compté
--     aujourd'hui »), pas un identifiant. Il ne permet de reconnaître personne.
--
-- ⚠️  Ne jamais ajouter ici une colonne qui distinguerait les visiteurs les uns
--     des autres — IP, empreinte, identifiant de session. Elle ferait basculer
--     l'ensemble hors de l'exemption, et imposerait le consentement.
--
-- ── Pourquoi deux compteurs et pas un ───────────────────────────────────────
--
-- `vues` répond à « quelles pages sont lues ». `visites_entrantes` répond à
-- « par où entre-t-on », et sa somme sur une journée donne le nombre de visites.
-- Un seul compteur mêlerait les deux : une page vue dix fois par un visiteur
-- pèserait autant que dix visiteurs, ce qui rend le chiffre inutilisable pour
-- juger de l'audience.

CREATE TABLE audience_publique (
  jour              date NOT NULL,

  -- Chemin de la page. VALIDÉ CÔTÉ SERVEUR contre une liste fermée avant
  -- écriture : jamais la valeur brute envoyée par le navigateur. Sans quoi
  -- n'importe qui pourrait faire grossir cette table à volonté, et y déposer
  -- des chemins du logiciel — qui portent, eux, des références de documents
  -- appartenant à un client.
  chemin            varchar(64) NOT NULL,

  -- Pages affichées. Incrémenté à chaque affichage.
  vues              integer NOT NULL DEFAULT 0 CHECK (vues >= 0),

  -- Visites dont cette page est la PREMIÈRE. Somme du jour = nombre de visites.
  visites_entrantes integer NOT NULL DEFAULT 0 CHECK (visites_entrantes >= 0),

  PRIMARY KEY (jour, chemin)
);

COMMENT ON TABLE audience_publique IS
  'Fréquentation agrégée des pages publiques. Ne contient aucun identifiant de '
  'visiteur : uniquement des compteurs. Exemptée de consentement à ce titre.';

-- Pas de RLS : cette table ne porte aucun `tenant_id`, et pour cause — elle
-- compte des visiteurs qui n'appartiennent à aucun client, et le plus souvent
-- n'ont pas encore de compte. Même statut que `parcours_inscription`.

-- Le tableau de bord lit par tranche de dates, et classe par fréquentation.
CREATE INDEX audience_publique_jour_idx ON audience_publique (jour);

-- `nodeos_app` écrit (chaque affichage), `nodeos_admin` lit (le tableau de bord).
GRANT SELECT, INSERT, UPDATE ON audience_publique TO nodeos_app;
GRANT SELECT ON audience_publique TO nodeos_admin;
