-- ══════════════════════════════════════════════════════════════════
-- 081 — Les rendez-vous enregistrés dans NØDE OS.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 15/10/2026 : le bouton « Ajouter à l'agenda »
-- qu'affiche NØDE Mail sous un message qui fixe un rendez-vous doit d'abord
-- mettre à jour « le calendrier qu'il y a déjà sur NØDE OS » — la vue
-- « Calendrier » de Projets, ET l'agenda « NØDE OS » que le miroir tient dans
-- Google Agenda ou Outlook (« Les deux », sa réponse).
--
-- ⚠️  Et cela ne pouvait PAS vivre dans Frappe. Le doctype `Event` y existe,
--     mais lu dans son source (v15.116) :
--       • un événement privé n'est visible QUE de son propriétaire et de ses
--         participants (`get_permission_query_conditions`), sans exception pour
--         un administrateur — le compte de service qui nourrit le miroir ne le
--         verrait jamais ; le rendre public le montrerait à toute l'équipe ;
--       • `send_reminder` vaut 1 par défaut, et `send_event_digest` envoie
--         chaque matin « Upcoming Events for Today », en anglais ;
--       • seul un `System Manager` peut en supprimer un.
--     Comme pour les étoiles (`mail_suivis`) : ce qui est À UNE PERSONNE se
--     garde chez nous, où le cloisonnement par personne existe.
--
-- ── Ce qui est gardé ─────────────────────────────────────────────────────────
--
-- Ce que la personne a choisi d'enregistrer, et rien d'autre : un titre, un
-- jour (ou plusieurs), une heure, un lieu, un lien de visioconférence, une note
-- d'origine (« D'après l'e-mail … »). `origine` est l'identifiant du message
-- d'où il vient : il évite de l'enregistrer deux fois, et le relie à lui.
--
-- ── Durée ────────────────────────────────────────────────────────────────────
--
-- Quatre-vingt-dix jours après le dernier jour du rendez-vous
-- (`ops/purger-donnees-perimees.sh`), ou avec la personne (cascade). Retirer un
-- rendez-vous le supprime : rien n'est gardé « annulé ».
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS rendez_vous (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  titre        text NOT NULL CHECK (char_length(titre) BETWEEN 1 AND 200),
  -- Le jour, à Paris. `dernier_jour` : un événement sur plusieurs jours, sans heure.
  jour         date NOT NULL,
  dernier_jour date,
  -- Heures MURALES de Paris : « 10 h » reste 10 h l'hiver comme l'été.
  debut        time,
  fin          time,
  lieu         text NOT NULL DEFAULT '' CHECK (char_length(lieu) <= 200),
  visio        text CHECK (visio IS NULL OR (visio LIKE 'https://%' AND char_length(visio) <= 1500)),
  note         text NOT NULL DEFAULT '' CHECK (char_length(note) <= 600),
  origine      text CHECK (origine IS NULL OR char_length(origine) <= 140),
  cree_le      timestamptz NOT NULL DEFAULT now(),
  modifie_le   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rendez_vous_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE,
  -- Une fin sans début n'a pas de sens ; un événement sur plusieurs jours n'a pas d'heure.
  CONSTRAINT rendez_vous_heures CHECK (debut IS NOT NULL OR fin IS NULL),
  CONSTRAINT rendez_vous_fin CHECK (fin IS NULL OR fin > debut),
  CONSTRAINT rendez_vous_jours CHECK (
    dernier_jour IS NULL OR (dernier_jour > jour AND dernier_jour <= jour + 14 AND debut IS NULL)
  )
);

-- Le même rendez-vous du même message, ajouté deux fois, ne fait qu'une ligne.
CREATE UNIQUE INDEX IF NOT EXISTS rendez_vous_une_fois
  ON rendez_vous (user_id, origine, jour, COALESCE(debut, '00:00'::time))
  WHERE origine IS NOT NULL;

-- Les lectures : ceux d'une personne, autour d'aujourd'hui.
CREATE INDEX IF NOT EXISTS rendez_vous_personne ON rendez_vous (user_id, jour);

ALTER TABLE rendez_vous ENABLE ROW LEVEL SECURITY;
ALTER TABLE rendez_vous FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON rendez_vous
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON rendez_vous TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il
-- n'a pas à connaître les rendez-vous de quiconque : de quoi compter.
REVOKE ALL ON rendez_vous FROM nodeos_admin;
GRANT SELECT (tenant_id, cree_le) ON rendez_vous TO nodeos_admin;

-- « Mes rendez-vous » entre dans les sources par défaut d'un agenda (lien
-- d'abonnement, miroir) — comme dans `SOURCES_PAR_DEFAUT`. Le code donne
-- toujours ses sources ; la valeur par défaut de la colonne suit, pour qu'elles
-- ne disent pas deux choses. Les agendas DÉJÀ réglés ne changent pas ici : la
-- source s'y ajoute quand la personne enregistre son premier rendez-vous.
ALTER TABLE agenda_abonnements
  ALTER COLUMN sources SET DEFAULT ARRAY['rendezvous', 'relances', 'taches', 'conges']::text[];
ALTER TABLE agenda_miroirs
  ALTER COLUMN sources SET DEFAULT ARRAY['rendezvous', 'relances', 'taches', 'conges']::text[];
