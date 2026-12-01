import { Download } from "lucide-react";
import { CadreOutil, metadonneesOutil } from "@/components/outils/cadre-outil";
import { outilParSlug } from "@/config/outils";

const OUTIL = outilParSlug("modele-devis-batiment")!;

export const metadata = metadonneesOutil(OUTIL);

const CONTENU = [
  "Vos coordonnées, celles du client et l'adresse du chantier",
  "Des lignes à 5,5, 10 ou 20 % : le total HT de chaque ligne se calcule seul",
  "La TVA par taux et le total TTC, calculés",
  "La mention de TVA réduite qui remplace l'attestation depuis février 2025",
  "Acompte, échéance, pénalités et indemnité de 40 €",
  "Le « bon pour accord » à signer, et un onglet « Mode d'emploi »",
];

export default function PageModeleDevis() {
  return (
    <CadreOutil outil={OUTIL}>
      <div className="mx-auto grid max-w-4xl gap-8 rounded-2xl border border-line bg-surface p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
        <ul className="space-y-3">
          {CONTENU.map((c) => (
            <li key={c} className="flex gap-3 text-[15px] leading-relaxed text-ink">
              <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[13px] text-white">
                ✓
              </span>
              {c}
            </li>
          ))}
        </ul>
        <div className="text-center">
          <a
            href="/outils/modele-devis-batiment/telecharger"
            download
            className="group inline-flex items-center gap-2 rounded-xl bg-accent px-6 py-4 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <Download className="size-4" />
            Télécharger le modèle (.xlsx)
          </a>
          <p className="mt-3 text-[13px] text-ink-faint">Excel, LibreOffice, Google Sheets. Sans inscription.</p>
        </div>
      </div>
    </CadreOutil>
  );
}
