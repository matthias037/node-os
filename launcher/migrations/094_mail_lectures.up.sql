-- ══════════════════════════════════════════════════════════════════
-- 094 — Lu ou pas encore : l'état de lecture de chaque message, par personne.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 20/10/2026 : « on ne voit pas quand un mail a
-- déjà été ouvert et est nouveau ». La liste de NØDE Mail montrait toutes les
-- lignes pareilles.
--
-- ⚠️  Pas chez Frappe, pour les raisons de la migration 080 : `seen` reçoit les
--     chaînes « SEEN »/« UNSEEN » dans une case à cocher (toujours 0), et
--     `_seen` est remis à zéro à chaque sauvegarde. Et chez Frappe, c'est le
--     compte de service qui écrit : un message ouvert par un commercial serait
--     « lu » pour toute l'équipe.
--
-- ── La règle, et ce que la table garde ───────────────────────────────────────
--
-- Un message REÇU est « nouveau » pour une personne quand :
--   - il est entré dans la boîte APRÈS qu'elle l'a découverte (`mail_vus.
--     decouverte_le`, ci-dessous) — sinon une boîte vieille de deux ans
--     s'afficherait en 854 messages non lus ;
--   - et qu'elle ne l'a pas encore ouvert.
--
-- Cette table ne garde que les EXCEPTIONS à la règle du temps : « je l'ai
-- ouvert » (`lu = true`), ou « remettez-le en non lu » (`lu = false`, qui vaut
-- aussi pour un message plus ancien que la découverte). Aucun objet, aucun
-- expéditeur : l'identifiant du message chez Frappe, comme `mail_suivis`.
--
-- ── PAR PERSONNE ─────────────────────────────────────────────────────────────
--
-- Trois collègues relèvent `contact@` : chacun a ses lignes. Ouvrir un message
-- ne le fait pas passer « lu » chez les deux autres.
--
-- ── Durée ────────────────────────────────────────────────────────────────────
--
-- Treize mois (`ops/purger-donnees-perimees.sh`). Un message de plus de douze
-- mois n'est plus jamais « nouveau » (`lib/mail/lecture-calcul.ts`) : la ligne
-- qui le disait lu ne sert donc plus à rien quand elle part.
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS mail_lectures (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  -- `Communication.name` chez Frappe. Aucune clé étrangère possible (le
  -- message vit dans MariaDB) : une ligne orpheline ne s'affiche nulle part.
  message_id varchar(140) NOT NULL,
  lu         boolean NOT NULL,
  -- Le dernier geste : l'ouverture, ou « marquer comme non lu ».
  le         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, message_id),
  CONSTRAINT mail_lectures_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE mail_lectures ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_lectures FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON mail_lectures
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Un état se pose, puis bascule. Rien ne s'efface depuis l'écran.
GRANT SELECT, INSERT, UPDATE ON mail_lectures TO nodeos_app;

-- L'exploitant n'a pas à savoir quel message telle personne a ouvert : de quoi
-- compter, rien de plus. C'est la règle de `mail_vus`.
REVOKE ALL ON mail_lectures FROM nodeos_admin;
GRANT SELECT (tenant_id, le) ON mail_lectures TO nodeos_admin;

-- ── Le jour où la personne a découvert la boîte ──────────────────────────────
--
-- `mail_vus.vu_le` avance à chaque passage ; il faut aussi une heure qui ne
-- bouge plus : avant elle, rien n'est « nouveau ». Pour les repères qui
-- existent déjà, c'est le dernier passage — ce qui est arrivé depuis s'affiche
-- en nouveau, exactement les messages que la pastille compte aujourd'hui.
--
-- ⚠️  La RLS de `mail_vus` est FORCÉE : même son propriétaire n'y voit aucune
--     ligne sans entreprise courante, et l'UPDATE ne toucherait RIEN — puis
--     le NOT NULL échouerait sur toute base qui a déjà des repères (vu sur une
--     vraie base, le 20/10/2026). Elle est levée le temps du remplissage, dans
--     la transaction de la migration, puis remise.
ALTER TABLE mail_vus ADD COLUMN IF NOT EXISTS decouverte_le timestamptz;
ALTER TABLE mail_vus NO FORCE ROW LEVEL SECURITY;
UPDATE mail_vus SET decouverte_le = vu_le WHERE decouverte_le IS NULL;
ALTER TABLE mail_vus FORCE ROW LEVEL SECURITY;
ALTER TABLE mail_vus ALTER COLUMN decouverte_le SET DEFAULT now();
ALTER TABLE mail_vus ALTER COLUMN decouverte_le SET NOT NULL;
