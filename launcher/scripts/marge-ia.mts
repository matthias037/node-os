/**
 * Ce que coûte et rapporte un tour d'agent, par niveau et par modèle.
 *
 *   ./ops/marge-ia.sh
 *
 * Croise les deux tableaux qui décident de la marge — les tarifs du fournisseur
 * (`config/llm-pricing.ts`) et le prix d'un tour en crédits
 * (`config/modeles-ia.ts`) — sans rien appeler : ni modèle, ni base. À relancer
 * après CHAQUE relevé de tarifs, et avant de changer l'ordre des modèles d'un
 * niveau : c'est de tête, sur un tarif périmé, que cet ordre a été décidé à
 * l'envers une fois (02/10/2026).
 */
import { PRICING_UPDATED_AT, priceOf } from "@/config/llm-pricing";
import { CREDITS_PAR_TOUR, LIBELLE_NIVEAU, MODELES, candidats, type NiveauIA } from "@/config/modeles-ia";
import { TOUR_TYPE, coutDuTourCentimes, valeurDuCreditCentimes } from "@/lib/admin/marge-ia";

const fr = (n: number, d = 2) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const credit = valeurDuCreditCentimes();

console.log(`Tarifs relevés le ${PRICING_UPDATED_AT}. Tour type : ${TOUR_TYPE.jetonsEntree} jetons envoyés, ${TOUR_TYPE.jetonsSortie} reçus.`);
console.log(`Un crédit vaut de ${fr(credit.min)} à ${fr(credit.max)} centime selon la recharge.\n`);

for (const niveau of ["faible", "moyen", "fort"] as NiveauIA[]) {
  const credits = CREDITS_PAR_TOUR[niveau];
  const tete = candidats(niveau, true)[0]?.id;
  console.log(`── ${LIBELLE_NIVEAU[niveau]} — ${credits} crédit${credits > 1 ? "s" : ""} le tour, vendu ${fr(credits * credit.min)} à ${fr(credits * credit.max)} c€`);
  for (const m of MODELES.filter((x) => x.niveau === niveau).sort((a, b) => a.rang - b.rang)) {
    const prix = priceOf(m.id);
    const cout = coutDuTourCentimes(m.id);
    const role = m.id === tete ? "TÊTE" : m.surDemande ? "sur demande" : m.specialise ? "spécialité" : "repli";
    if (!prix || cout === null) {
      console.log(`   ${m.id.padEnd(22)} ${role.padEnd(12)} tarif INCONNU`);
      continue;
    }
    const marge = (vente: number) => `${Math.round(((vente - cout) / vente) * 100)} %`;
    console.log(
      `   ${m.id.padEnd(22)} ${role.padEnd(12)} ${fr(prix.inputUsdPerMillion)} $ / ${fr(prix.outputUsdPerMillion)} $` +
        `   coût ${fr(cout)} c€   marge ${marge(credits * credit.min)} à ${marge(credits * credit.max)}`,
    );
  }
  console.log("");
}
