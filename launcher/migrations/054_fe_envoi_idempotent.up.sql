-- ═══════════════════════════════════════════════════════════════════════════
-- Rendre l'envoi d'une facture RÉELLEMENT idempotent
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le défaut que cette migration répare ───────────────────────────────────
--
-- L'envoi déposait la facture chez la plateforme PUIS écrivait la ligne du
-- registre, le tout dans une seule transaction. Le verrou consultatif empêchait
-- bien deux clics simultanés, mais pas ceci :
--
--   1. la plateforme reçoit la facture et répond ;
--   2. l'INSERT ou le COMMIT échoue (lien coupé, processus tué, délai dépassé
--      côté client alors que la plateforme, elle, a bien reçu) ;
--   3. la transaction est annulée : la facture est PARTIE, et rien ne le dit ;
--   4. la personne réessaie — et la facture part une SECONDE fois.
--
-- En production, une facture part réellement au client ET à l'administration
-- fiscale, et chaque dépôt est facturé à l'éditeur. Un double envoi n'est donc
-- pas un désagrément : c'est une pièce comptable en double chez un tiers.
--
-- ── Ce qu'on change ────────────────────────────────────────────────────────
--
-- La ligne du registre est désormais écrite AVANT l'appel, sans identifiant de
-- plateforme (`id_plateforme IS NULL`, état `api:envoi_en_cours`). C'est elle
-- qui tient le verrou, et elle survit à tout ce qui peut échouer ensuite.
--
--   • l'appel aboutit   → on y écrit l'identifiant rendu par la plateforme ;
--   • refus NET (4xx)   → rien n'a été déposé : la ligne passe en `api:echec`
--                         et la personne peut réessayer ;
--   • issue INCERTAINE  → la ligne RESTE en `envoi_en_cours`, et c'est la
--     (délai, 5xx)        plateforme qui tranchera : la passe de fond liste ses
--                         factures sortantes et cherche notre `external_id`.
--                         Trouvée → identifiant récupéré ; absente au bout d'un
--                         quart d'heure → `api:echec`, réessai possible.
--
-- On ne devine JAMAIS à la place de la plateforme : tant qu'elle n'a pas
-- répondu, la facture reste « en cours » et aucun second envoi n'est possible.

ALTER TABLE fe_factures ALTER COLUMN id_plateforme DROP NOT NULL;

-- Une ligne « en cours » n'a pas encore d'identifiant. PostgreSQL admet
-- plusieurs NULL dans une contrainte d'unicité : c'est ce qu'il nous faut, et
-- l'unicité par document (index `fe_factures_emise`) continue, elle, d'empêcher
-- deux envois de la même facture.
COMMENT ON COLUMN fe_factures.id_plateforme IS
  'Identifiant chez la plateforme. NULL = envoi en cours, issue encore inconnue.';

-- Les lignes à réconcilier : très peu, mais interrogées à chaque passe.
CREATE INDEX fe_factures_a_reconcilier ON fe_factures (tenant_id, environnement, cree_le)
  WHERE sens = 'emise' AND id_plateforme IS NULL;

-- ═══════════════════════════════════════════════════════════════════════════
-- Rattacher une connexion OAuth au NAVIGATEUR qui l'a ouverte
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Le retour de la plateforme arrive sur le domaine racine, sans session : seul
-- l'`etat` disait à quelle entreprise rattacher le compte. Or cet état voyage
-- dans une URL, et une URL se transmet.
--
--   1. l'attaquant, Dirigeant d'un espace, ouvre « Relier » et RELÈVE son état
--      dans la barre d'adresse, sans aller plus loin ;
--   2. dans les dix minutes, il fait ouvrir ce lien à un autre dirigeant, déjà
--      connecté chez la plateforme, qui approuve ;
--   3. le compte de la VICTIME se rattache à l'espace de l'ATTAQUANT, qui peut
--      dès lors émettre en son nom et lire ses factures d'achat.
--
-- PKCE n'y change rien : il lie le code au vérificateur, pas le consentement au
-- navigateur qui l'a demandé. On pose donc, à l'ouverture, un témoin dans le
-- navigateur, et l'on n'en garde ici que l'EMPREINTE : un lecteur de la base ne
-- peut pas fabriquer le témoin correspondant.
--
-- Colonne NULLABLE : les états déjà posés n'en ont pas. Ils expirent en dix
-- minutes, et le code les refuse — le défaut est fermé dès la migration.

ALTER TABLE fe_etats_oauth ADD COLUMN empreinte_navigateur char(64);

-- ═══════════════════════════════════════════════════════════════════════════
-- Une seule relève à la fois par entreprise
-- ═══════════════════════════════════════════════════════════════════════════
--
-- La passe de fond ne se chevauchait pas elle-même (verrou en mémoire), mais le
-- bouton « Synchroniser maintenant » l'appelait DIRECTEMENT : un clic pendant
-- une passe créait deux fois les mêmes brouillons d'achat — deux dettes
-- fournisseur identiques dans l'ERP — et signalait deux fois l'encaissement.
--
-- Un verrou consultatif ne conviendrait pas : la relève enchaîne plusieurs
-- transactions, alors qu'un tel verrou meurt avec la sienne. Une date posée en
-- base tient, elle, à travers tout : elle survit aux redémarrages, vaut pour
-- plusieurs instances, et se périme d'elle-même si un processus meurt en route.

ALTER TABLE fe_connexions ADD COLUMN synchro_debutee_le timestamptz;

