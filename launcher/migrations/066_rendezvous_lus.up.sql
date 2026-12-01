-- ═════════════════════════════════════════════════════════════════════════════
-- 066 — Les rendez-vous de la personne, LUS dans son agenda (Google Agenda,
--       Outlook) et affichés sur son accueil.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- « Vos rendez-vous Outlook ou Google, lus dans NØDE OS » figurait sous « Pas
-- encore » sur l'écran des connecteurs. Jusqu'ici, tout allait dans UN sens :
-- les échéances de NØDE OS vers l'agenda. Ceci est le sens inverse : les
-- rendez-vous d'aujourd'hui et de demain, lus au moment où la personne ouvre
-- son accueil (`lib/agenda/rendezvous*.ts`).
--
-- ── Ce que cette table NE contient PAS ───────────────────────────────────────
--
-- Aucun rendez-vous. Ni intitulé, ni heure, ni lieu : ils sont lus chez le
-- fournisseur à chaque ouverture de l'accueil, affichés, et oubliés. Il n'y a
-- ici que la DEMANDE de la personne (une ligne = « lisez mes rendez-vous »),
-- et la trace de la dernière lecture : sa date, ou le mot qui dit pourquoi elle
-- n'a pas abouti.
--
-- ── Pourquoi une demande à part ──────────────────────────────────────────────
--
-- Relier son agenda Outlook, c'est donner à Microsoft de quoi lire l'agenda
-- entier — il ne propose rien de plus étroit pour y écrire. Nous avons promis
-- de ne pas le lire. Cette ligne est ce qui tient la promesse : sans elle, rien
-- n'est lu, quelle que soit l'autorisation que le compte relié porte.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS rendezvous_lectures (
  -- Une demande par compte relié : elle part avec lui (délier = cascade).
  compte_id   uuid PRIMARY KEY REFERENCES comptes_relies(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL,
  -- Quand la personne l'a demandé. L'écran le lui redit.
  demande_le  timestamptz NOT NULL DEFAULT now(),
  -- ── La preuve que cela fonctionne ────────────────────────────────────────
  -- Même règle que le reste de l'écran : pas de « Branché » sur parole. La
  -- dernière lecture qui a abouti, et combien de rendez-vous elle a rendus —
  -- un nombre, jamais leur contenu.
  lu_le       timestamptz,
  nombre      integer CHECK (nombre IS NULL OR nombre >= 0),
  -- Pourquoi la dernière tentative n'a pas abouti : un mot de notre liste
  -- (`lib/agenda/rendezvous.ts`), jamais le texte d'un fournisseur. NULL quand
  -- la dernière tentative a abouti.
  refus       varchar(24),
  refus_le    timestamptz,
  -- La demande ne peut pas être rattachée à la personne d'une AUTRE
  -- entreprise, même si la politique était contournée.
  CONSTRAINT rendezvous_lectures_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS rendezvous_lectures_user_idx ON rendezvous_lectures (user_id);

ALTER TABLE rendezvous_lectures ENABLE ROW LEVEL SECURITY;
ALTER TABLE rendezvous_lectures FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON rendezvous_lectures
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON rendezvous_lectures TO nodeos_app;

-- ⚠️  Le rôle d'exploitation reçoit d'office la lecture de toute table neuve
--     (`postgres/init/00-create-owner.sh`) : on la lui retire, et on ne lui
--     rend RIEN. Aucune passe de fond ne lit de rendez-vous — c'est la personne
--     qui les demande, en ouvrant son accueil — et l'exploitant n'a pas à
--     savoir qui regarde son agenda.
REVOKE ALL ON rendezvous_lectures FROM nodeos_admin;

-- ── Un cinquième usage pour une liaison ─────────────────────────────────────
--
-- « rendezvous » : la personne relie son compte pour que NØDE OS y LISE ses
-- rendez-vous. Noté avec l'état de la liaison, comme les quatre autres : c'est
-- ce qui dit, au retour, quoi vérifier et où ramener la personne.
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous'));
