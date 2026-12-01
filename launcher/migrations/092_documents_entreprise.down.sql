-- Retour arrière : chaque entreprise perd la liste de ses documents déposés et
-- leur texte. Les ORIGINAUX restent sur le volume `documents_entreprise`, que
-- ce retour arrière ne touche pas : à vider à la main si l'on renonce à la
-- fonction (`ops/DEPLOIEMENT.md`).
DROP TABLE IF EXISTS documents_passages;
DROP TABLE IF EXISTS documents_ocr_mois;
DROP TABLE IF EXISTS documents_entreprise;
