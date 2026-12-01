-- 046 — NØDE MarketSeek : les études de marché.
--
-- ════════════════════════════════════════════════════════════════════════════
-- CE QUE CETTE TABLE REMPLACE
-- ════════════════════════════════════════════════════════════════════════════
--
-- Une maquette : trois études écrites en dur dans `app/marketseek/page.tsx`,
-- zéro appel réseau, et un module « bientôt disponible » compris dans le
-- forfait Pro Business. Cette table est ce qui manquait pour que le module
-- existe.
--
-- ── ⚠️  UNE ÉTUDE EST UN TRAVAIL LONG, DONC UN ÉTAT QUI AVANCE ─────────────
--
-- Une étude enchaîne une dizaine d'étapes — un plan de recherche, six sections
-- documentées sur le web, une synthèse — et chacune prend jusqu'à une minute.
-- Aucune requête HTTP ne peut porter le tout. La ligne garde donc `etape`, la
-- prochaine à exécuter, et chaque appel à `/avancer` en fait UNE. Le client
-- relance tant que la page est ouverte ; l'ordonnanceur relance sinon. C'est ce
-- qui tient la promesse « en une heure » même si l'onglet est fermé.
--
-- ── ⚠️  LE VERROU DE TRAITEMENT, COMME POUR LES SESSIONS ───────────────────
--
-- Deux appels concurrents — le client ET l'ordonnanceur, ou un double clic —
-- exécuteraient la même étape deux fois : deux fois les recherches, deux fois
-- les appels au modèle, un seul résultat. `traitement_debute_le` refuse le
-- second ; il se périme à cinq minutes, sinon un serveur redémarré en pleine
-- étape laisserait l'étude bloquée pour toujours.
--
-- ── ⚠️  LE PRIX EST DÉBITÉ AU LANCEMENT, ET REMBOURSÉ À L'ÉCHEC ──────────────
--
-- Un tarif fixe, connu avant de cliquer — pas un compteur qui tourne pendant
-- une heure sans qu'on sache où il s'arrête. `credit_ref` porte la référence du
-- débit : c'est elle qui permet le remboursement idempotent quand l'étude
-- échoue trois fois sur la même étape.

CREATE TABLE marketseek_etudes (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- ⚠️  `ON DELETE SET NULL` : une étude appartient à l'entreprise, pas au
  --     compte qui l'a lancée. Le nom est recopié pour que la fiche reste lisible.
  user_id               uuid REFERENCES users(id) ON DELETE SET NULL,
  auteur_nom            varchar(200) NOT NULL DEFAULT '',

  sujet                 varchar(200) NOT NULL,
  perimetre             varchar(200) NOT NULL DEFAULT '',
  objectif              text NOT NULL DEFAULT '',

  statut                text NOT NULL DEFAULT 'en_cours'
                        CHECK (statut IN ('en_cours', 'terminee', 'echec')),
  -- La prochaine étape à exécuter, et le total pour la jauge.
  etape                 smallint NOT NULL DEFAULT 0,
  etapes_total          smallint NOT NULL DEFAULT 0,
  -- Échecs consécutifs sur l'étape courante. Trois → échec définitif.
  tentatives            smallint NOT NULL DEFAULT 0,

  plan                  jsonb,
  -- L'instantané des données de l'entreprise, pris AU LANCEMENT avec la
  -- session de la personne — les étapes de fond n'ont pas ses droits.
  interne               jsonb,
  sources               jsonb NOT NULL DEFAULT '[]'::jsonb,
  sections              jsonb NOT NULL DEFAULT '[]'::jsonb,
  synthese              jsonb,
  erreur                text,

  credits_debites       integer NOT NULL DEFAULT 0,
  credit_ref            varchar(120),
  traitement_debute_le  timestamptz,

  cree_le               timestamptz NOT NULL DEFAULT now(),
  maj_le                timestamptz NOT NULL DEFAULT now(),
  terminee_le           timestamptz
);

CREATE INDEX marketseek_etudes_liste ON marketseek_etudes (tenant_id, cree_le DESC);
-- Ce que l'ordonnanceur cherche : les études qui avancent encore.
CREATE INDEX marketseek_etudes_en_cours ON marketseek_etudes (maj_le)
  WHERE statut = 'en_cours';

ALTER TABLE marketseek_etudes ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketseek_etudes FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON marketseek_etudes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON marketseek_etudes TO nodeos_app;

-- ⚠️  L'exploitant ne lit que ce qu'il faut pour DÉCOUVRIR les études en cours,
--     tous clients confondus — comme les occurrences d'Autopilot. Le contenu
--     d'une étude est un document du client ; l'ordonnanceur ne le lit jamais
--     par ce rôle, il repasse par `withTenant` avec le contexte du client.
GRANT SELECT ON marketseek_etudes TO nodeos_admin;

-- ⚠️  Rien pour `nodeos_worker` : toute la boucle passe par `withTenant`, donc
--     le rôle applicatif, depuis la route interne. Même choix qu'Autopilot.
