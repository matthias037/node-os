import { CadreOutil, metadonneesOutil } from "@/components/outils/cadre-outil";
import { CalculateurTva } from "@/components/outils/calculateur-tva";
import { outilParSlug } from "@/config/outils";

const OUTIL = outilParSlug("tva-travaux")!;

export const metadata = metadonneesOutil(OUTIL);

export default function PageTvaTravaux() {
  return (
    <CadreOutil outil={OUTIL}>
      <CalculateurTva />
    </CadreOutil>
  );
}
