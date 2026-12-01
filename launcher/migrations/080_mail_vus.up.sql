-- ══════════════════════════════════════════════════════════════════
-- 080 — Les nouveaux messages : jusqu'où chaque personne a vu chaque boîte.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 15/10/2026 : « ça serait intéressant de mettre un
-- système de notifications pour les nouveaux mails ».
--
-- ⚠️  Et cela ne pouvait PAS s'appuyer sur Frappe. Le module de messagerie n'a
--     volontairement aucun état « lu » (`lib/mail/messages.ts` l'explique en
--     détail) : le champ `Communication.seen` est de type `Check` mais la relève
--     IMAP y écrit les CHAÎNES « SEEN »/« UNSEEN », que `cint()` ramène toutes
--     deux à 0 — mesuré sur les 95 messages du premier client, `SUM(seen) = 0`.
--     Et le second mécanisme, `_seen`, est remis à zéro à chaque sauvegarde du
--     document : un `on_update` d'ERPNext effaçait l'état de lecture de toute
--     l'équipe.
--
-- Une pastille honnête ne dit donc pas « non lus » — elle dit « nouveaux depuis
-- votre dernier passage », et c'est NOTRE repère qui le sait.
--
-- ── Ce qui est gardé, et rien d'autre ────────────────────────────────────────
--
-- Une heure, par personne et par boîte. Aucun identifiant de message, aucun
-- objet, aucun expéditeur : « nouveau » se déduit de la date d'entrée du
-- message chez Frappe, comparée à cette heure-là. Les marchés publics gardaient
-- des numéros d'avis (`marches_vus`) parce qu'un avis peut sortir d'une liste
-- puis y revenir ; un message, lui, n'arrive qu'une fois.
--
-- ── PAR PERSONNE, et c'est tout l'intérêt ────────────────────────────────────
--
-- Trois collègues relèvent `contact@` : chacun a sa ligne, donc sa pastille.
-- C'est la question que l'absence d'état « lu » laissait ouverte (« que veut
-- dire LU quand trois personnes relèvent la même boîte ? ») et la réponse
-- retenue : rien n'est partagé, personne ne fait disparaître la pastille d'un
-- autre.
--
-- ── Première visite : le compteur part de ZÉRO ───────────────────────────────
--
-- Pas de ligne = la boîte est découverte maintenant. Le code pose alors le
-- repère à l'heure courante et annonce zéro nouveau. Sans cette règle, un
-- salarié qui reçoit l'accès à une boîte dépouillée depuis deux ans y lirait
-- « 854 nouveaux » — un compteur qui ne veut rien dire, exactement ce que le
-- module avait refusé d'afficher.
--
-- ── Durée ────────────────────────────────────────────────────────────────────
--
-- Treize mois après le dernier passage (`ops/purger-donnees-perimees.sh`), ou
-- avec la personne, ou avec la boîte — les deux clés étrangères l'emportent en
-- cascade. Qui n'est plus venu depuis treize mois n'attend plus de pastille :
-- à son retour, le repère se repose à zéro.
-- ══════════════════════════════════════════════════════════════════

-- La clé étrangère tenant-sûre ci-dessous l'exige : `mail_boites` n'avait que
-- sa clé primaire. Sans cette unicité, une ligne de `mail_vus` pourrait
-- désigner la boîte d'une AUTRE entreprise si la politique était contournée —
-- c'est la garde que `marches_vus` a sur `users(id, tenant_id)`.
ALTER TABLE mail_boites
  ADD CONSTRAINT mail_boites_id_tenant UNIQUE (id, tenant_id);

CREATE TABLE IF NOT EXISTS mail_vus (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL,
  boite_id  uuid NOT NULL,
  -- Le dernier passage de cette personne sur cette boîte. Comparé à la date
  -- d'ENTRÉE du message chez Frappe (`creation`), pas à sa date d'envoi : un
  -- message retardé en route est nouveau pour nous le jour où il entre.
  vu_le     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, boite_id),
  CONSTRAINT mail_vus_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT mail_vus_boite_fk
    FOREIGN KEY (boite_id, tenant_id) REFERENCES mail_boites(id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE mail_vus ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_vus FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON mail_vus
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Un repère se pose, puis se met à jour. Rien ne s'efface à la main.
GRANT SELECT, INSERT, UPDATE ON mail_vus TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il
-- n'a pas à savoir quand telle personne a ouvert sa boîte : de quoi compter.
REVOKE ALL ON mail_vus FROM nodeos_admin;
GRANT SELECT (tenant_id, vu_le) ON mail_vus TO nodeos_admin;
