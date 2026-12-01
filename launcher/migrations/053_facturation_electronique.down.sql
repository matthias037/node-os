-- Retour arrière.
--
-- ⚠️  `fe_factures` porte le CONTENU de toutes les factures reçues et la trace
--     de tout ce qui a été transmis : des pièces à conservation obligatoire.
--     Un `DROP TABLE` les effacerait sans recours, au pire moment — celui où
--     l'on défait une migration parce que quelque chose ne va pas.
--
--     Les tables qui portent des pièces sont donc RENOMMÉES, pas détruites.
--     Les reprendre demande une main humaine ; c'est le but.
--
-- `fe_etats_oauth`, elle, ne contient que des consentements en cours, valables
-- dix minutes : rien à conserver.

DROP TABLE IF EXISTS fe_etats_oauth;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'fe_factures') THEN
    IF EXISTS (SELECT 1 FROM fe_factures) THEN
      EXECUTE 'ALTER TABLE fe_factures RENAME TO fe_factures_conservee_053';
      RAISE NOTICE 'fe_factures contenait des pièces : renommée en fe_factures_conservee_053.';
    ELSE
      DROP TABLE fe_factures;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'fe_connexions') THEN
    IF EXISTS (SELECT 1 FROM fe_connexions) THEN
      EXECUTE 'ALTER TABLE fe_connexions RENAME TO fe_connexions_conservee_053';
      RAISE NOTICE 'fe_connexions contenait des connexions : renommée en fe_connexions_conservee_053.';
    ELSE
      DROP TABLE fe_connexions;
    END IF;
  END IF;
END $$;
