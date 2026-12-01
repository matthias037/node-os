-- ═══════════════════════════════════════════════════════════════════════════
-- Relances d'impayé, et liste de diffusion
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. LES RELANCES D'IMPAYÉ ───────────────────────────────────────────────
--
-- La tâche de fond tourne toutes les cinq minutes. Sans mémoire de ce qui a
-- déjà été envoyé, elle expédierait la même relance 288 fois par jour — ce qui
-- ferait classer notre domaine en indésirable en une matinée, et perdrait par
-- la même occasion les e-mails d'invitation et de réinitialisation.
--
-- ── Pourquoi `episode` fait partie de la clé ────────────────────────────────
--
-- Un client peut tomber en impayé, régulariser, puis retomber trois mois plus
-- tard. La date de début de l'impayé identifie l'ÉPISODE : le second lui redonne
-- droit à la série complète de relances. Sans cette colonne, un client
-- régularisé puis de nouveau en défaut ne serait jamais prévenu, et découvrirait
-- l'annulation de son abonnement sans avoir reçu un seul message.
--
-- ── Hors RLS, comme `past_due_lookup`, et pour la même raison ──────────────
--
-- ⚠️  Cette table est écrite par une tâche de fond, qui n'a AUCUN tenant
--     courant. Une politique `tenant_id = app_current_tenant()` la rendrait
--     invisible et l'écriture échouerait — c'est exactement le défaut qui avait
--     empêché la règle des trois jours d'annuler quoi que ce soit, en silence.
--
--     Le compromis est acceptable parce qu'elle ne contient AUCUNE donnée
--     personnelle : un identifiant d'entreprise, deux dates, un entier. Pas
--     d'adresse, pas de montant, pas de nom.
CREATE TABLE IF NOT EXISTS billing_relances (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Début de l'épisode d'impayé — la valeur de `past_due_since` au moment de
  -- l'envoi. Recopiée et non référencée : elle doit survivre à la
  -- régularisation, qui efface `past_due_since`.
  episode   timestamptz NOT NULL,
  -- Jours écoulés depuis le début de l'épisode au moment de l'envoi.
  palier    smallint NOT NULL,
  envoye_le timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, episode, palier)
);

COMMENT ON TABLE billing_relances IS
  'Relances d''impayé déjà expédiées. Sans elle, la tâche des 5 minutes réenverrait le même message 288 fois par jour.';

GRANT SELECT, INSERT ON billing_relances TO nodeos_worker;
GRANT SELECT ON billing_relances TO nodeos_app;

-- ── 2. LA LISTE DE DIFFUSION ───────────────────────────────────────────────
--
-- ⚠️  Hors RLS aussi, et ce n'est PAS le même raisonnement que ci-dessus : cette
--     liste n'appartient à aucune entreprise cliente. Elle appartient à
--     l'éditeur, et n'est lisible que par le super-administrateur. Y coller une
--     politique par tenant n'aurait aucun sens — il n'y a pas de tenant.
--
-- ── Le jeton n'est pas un confort, c'est la condition de légalité ──────────
--
-- Tout message de prospection doit porter un moyen de se désinscrire « simple
-- et gratuit », sans compte ni mot de passe (art. L34-5 CPCE, et RGPD art. 7-3
-- pour le retrait du consentement, qui doit être aussi facile à donner qu'à
-- retirer). Le jeton est ce moyen : il voyage dans l'URL du lien de
-- désinscription, il est long et aléatoire, et il ne donne accès à RIEN d'autre.
--
-- ── La preuve du consentement ──────────────────────────────────────────────
--
-- `consentement_le`, `source` et `consentement_ip` existent parce que la charge
-- de la preuve pèse sur le responsable de traitement : en cas de plainte, il
-- faut pouvoir montrer QUAND, D'OÙ et COMMENT l'adresse est arrivée. Une liste
-- sans cette trace est une liste indéfendable.
CREATE TABLE IF NOT EXISTS newsletter_abonnes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email            varchar(255) NOT NULL,

  -- Long et aléatoire : c'est la seule clé qui autorise la désinscription.
  jeton            varchar(64) NOT NULL UNIQUE,

  consentement_le  timestamptz NOT NULL DEFAULT now(),
  -- D'où vient l'inscription : « site », « admin », « inscription ».
  source           varchar(40) NOT NULL,
  consentement_ip  inet,

  -- ⚠️  On NE SUPPRIME PAS une désinscription : on la date. Supprimer la ligne
  --     ferait perdre la preuve que la personne s'est opposée, et un ré-import
  --     du même fichier la réinscrirait sans que rien ne l'empêche. C'est la
  --     faute classique des listes de diffusion, et elle est sanctionnée.
  desinscrit_le    timestamptz,

  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Insensible à la casse : `Jean@X.fr` et `jean@x.fr` sont la même boîte, et
-- les compter deux fois ferait recevoir deux exemplaires de chaque envoi.
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_abonnes_email_key
  ON newsletter_abonnes (LOWER(email));

CREATE INDEX IF NOT EXISTS newsletter_abonnes_actifs_idx
  ON newsletter_abonnes (created_at) WHERE desinscrit_le IS NULL;

COMMENT ON TABLE newsletter_abonnes IS
  'Liste de diffusion de l''éditeur. Hors RLS : elle n''appartient à aucun tenant. Une désinscription est datée, jamais supprimée.';

-- ── 3. CE QUI A DÉJÀ ÉTÉ EXPÉDIÉ, PAR CAMPAGNE ─────────────────────────────
--
-- ⚠️  Un envoi SMTP est lent : quelques centaines de destinataires prennent
--     plusieurs minutes, et la requête qui le déclenche peut expirer, être
--     coupée, ou l'onglet fermé. Sans cette table, relancer l'envoi
--     réexpédierait à ceux qui ont déjà reçu — le défaut le plus visible et le
--     plus coûteux qu'une liste de diffusion puisse produire.
--
--     Avec elle, l'envoi est REPRENABLE : on ne prend que les abonnés qui n'ont
--     pas de ligne pour cette campagne, et relancer termine au lieu de doubler.
CREATE TABLE IF NOT EXISTS newsletter_envois (
  campagne  varchar(80) NOT NULL,
  abonne_id uuid NOT NULL REFERENCES newsletter_abonnes(id) ON DELETE CASCADE,
  envoye_le timestamptz NOT NULL DEFAULT now(),
  -- Renseigné quand l'expédition a échoué : on garde la trace pour ne pas
  -- boucler, et pour pouvoir dire à l'exploitant combien n'ont pas reçu.
  echec     text,
  PRIMARY KEY (campagne, abonne_id)
);

COMMENT ON TABLE newsletter_envois IS
  'Un envoi par (campagne, abonné). Rend l''expédition reprenable : sans elle, une relance réexpédie à tout le monde.';

GRANT SELECT, INSERT, UPDATE ON newsletter_abonnes TO nodeos_app;
GRANT SELECT, INSERT ON newsletter_envois TO nodeos_app;
