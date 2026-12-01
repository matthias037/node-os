-- ═══════════════════════════════════════════════════════════════════════════
-- Qui peut lire une session : privé, ou partagé dans l'entreprise
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le défaut que cette migration ferme ────────────────────────────────────
--
-- Jusqu'ici la SEULE frontière était l'entreprise. Tout salarié pouvait lire,
-- ÉCOUTER, renommer les intervenants, relancer l'analyse — donc débiter les
-- crédits communs — et SUPPRIMER définitivement la session d'un collègue.
--
-- Y compris un « entretien », l'un des trois types livrés : l'enregistrement
-- d'un entretien annuel, avec ses points forts, ses axes de progrès et le nom
-- de la personne évaluée, était lisible par toute l'entreprise.
--
-- ── Deux valeurs, pas trois ────────────────────────────────────────────────
--
-- « privee » et « entreprise ». Le Dirigeant n'est pas une troisième valeur :
-- son accès est une RÈGLE, pas un état de la ligne. Une troisième valeur
-- obligerait à choisir, pour chaque session, entre trois options dont deux se
-- ressemblent — et c'est exactement ce que personne ne fait correctement.
--
-- ⚠️  PAS DE `DEFAULT`, et c'est délibéré, contre l'habitude du reste du schéma.
--     Un défaut silencieux est précisément le mécanisme qui a produit le trou
--     actuel. `NOT NULL` sans défaut fait ÉCHOUER tout chemin d'insertion qui
--     oublierait la colonne, au lieu de publier la session à toute l'entreprise.
--     Ne pas « corriger » cette omission.
--
-- ── Pourquoi `sujet_user_id` ───────────────────────────────────────────────
--
-- Sans lui, le produit ne peut pas distinguer deux documents qui n'ont rien à
-- voir : un salarié qui enregistre SON PROPRE entretien annuel, et un dirigeant
-- qui enregistre celui d'un salarié.
--
-- Le premier peut servir de preuve au salarié dans un contentieux prud'homal.
-- Donner à l'employeur un accès silencieux à la preuve de son adversaire ne se
-- défend pas — aucune mention dans les conditions générales ne le rendrait
-- défendable. Le second est un document de gestion, que le Dirigeant lit
-- légitimement.
--
-- La colonne dit DE QUI on parle. L'auteur dit QUI a enregistré. Quand les deux
-- sont la même personne et que la session est privée, elle est hors d'atteinte
-- du Dirigeant : c'est le seul cas, et il est nommé.

CREATE TYPE ia_session_visibilite AS ENUM ('privee', 'entreprise');

ALTER TABLE ia_sessions
  ADD COLUMN IF NOT EXISTS visibilite ia_session_visibilite,
  ADD COLUMN IF NOT EXISTS sujet_user_id uuid;

-- Les sessions DÉJÀ enregistrées étaient, de fait, visibles par l'entreprise
-- entière. On ne peut pas prétendre après coup qu'elles étaient privées : ce
-- serait réécrire l'histoire, et elles ont pu être lues. On les déclare pour ce
-- qu'elles ont toujours été.
--
-- ⚠️  Les ENTRETIENS font exception. Le Dirigeant se verra proposer, à son
--     premier passage dans les réglages, de les repasser en privé — avec le
--     nombre de lignes concernées affiché AVANT confirmation. C'est sa
--     décision, pas la nôtre : les basculer d'office retirerait à des managers
--     l'accès à des documents qu'ils utilisent peut-être.
UPDATE ia_sessions SET visibilite = 'entreprise' WHERE visibilite IS NULL;

ALTER TABLE ia_sessions ALTER COLUMN visibilite SET NOT NULL;

-- Cohérence de tenant, comme pour l'auteur : on ne rattache pas le sujet d'un
-- entretien à quelqu'un d'une autre entreprise.
ALTER TABLE ia_sessions
  ADD CONSTRAINT ia_sessions_sujet_fk
  FOREIGN KEY (sujet_user_id, tenant_id) REFERENCES users(id, tenant_id)
  ON DELETE SET NULL;

-- ── L'index qui sert le filtre ET les statistiques ─────────────────────────
--
-- La vignette d'accueil fait `GROUP BY type, statut` et n'était servie par
-- AUCUN index : `ia_sessions_statut_idx (tenant_id, statut)` ne couvre ni
-- `type` ni `duree_ms`. C'était un parcours complet de la table à chaque
-- ouverture de /sessions.
--
-- Les colonnes INCLUDE portent à la fois la somme des durées ET les trois
-- champs du prédicat de visibilité : l'agrégat devient un parcours d'index
-- seul, sans toucher la table. Le filtre de sécurité est donc GRATUIT ici —
-- il est servi par un index qui, en plus, supprime un parcours complet.
CREATE INDEX IF NOT EXISTS ia_sessions_stats_idx
  ON ia_sessions (tenant_id, type, statut)
  INCLUDE (duree_ms, user_id, sujet_user_id, visibilite);

-- ── La règle du Dirigeant ──────────────────────────────────────────────────
--
-- Il fixe la RÈGLE, pas la case. Deux raisons :
--
--   • une session est lisible dès sa création. Entre l'enregistrement et son
--     arbitrage, la fuite a déjà eu lieu. Un défaut appliqué à l'insertion
--     n'est jamais en retard ;
--   • il n'était pas dans la pièce. Il n'a pas l'information pour trancher
--     réunion par réunion.
--
-- Précédent suivi : `tenants.ai_conversations_shared` (migration 012).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS sessions_visibilite_reunion  ia_session_visibilite NOT NULL DEFAULT 'entreprise',
  ADD COLUMN IF NOT EXISTS sessions_visibilite_entretien ia_session_visibilite NOT NULL DEFAULT 'privee',
  ADD COLUMN IF NOT EXISTS sessions_visibilite_audit    ia_session_visibilite NOT NULL DEFAULT 'entreprise',
  -- Quand il est posé, le créateur VOIT la visibilité mais ne la change pas.
  ADD COLUMN IF NOT EXISTS sessions_visibilite_imposee boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN ia_sessions.visibilite IS
  'privee = auteur seul (et sujet). entreprise = tous les salariés du tenant.';
COMMENT ON COLUMN ia_sessions.sujet_user_id IS
  'Personne dont la session PARLE (entretien). Distincte de l''auteur.';
