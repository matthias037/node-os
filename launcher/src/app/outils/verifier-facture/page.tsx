import { CadreOutil, metadonneesOutil } from "@/components/outils/cadre-outil";
import { VerificateurFacture } from "@/components/outils/verificateur-facture";
import { outilParSlug } from "@/config/outils";

const OUTIL = outilParSlug("verifier-facture")!;

export const metadata = metadonneesOutil(OUTIL);

export default function PageVerifierFacture() {
  return (
    <CadreOutil outil={OUTIL}>
      <VerificateurFacture />
    </CadreOutil>
  );
}
