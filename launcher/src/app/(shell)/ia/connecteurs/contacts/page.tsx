import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { RelectureDuCarnet } from "@/components/ia/contacts-import";
import { PageHeader } from "@/components/ui/page-header";
import { getSessionOrNull } from "@/lib/auth/session";
import { FOURNISSEURS, estUnFournisseur, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { carnetDe, carnetsEnAttente } from "@/lib/contacts/depot";
import { fournisseursDeContacts, pistesOuvertesA } from "@/lib/contacts/ouverture";

export const metadata: Metadata = {
  title: "Choisir mes contacts",
  description: "Les contacts lus dans votre carnet Google ou Outlook : touchez ceux qui deviennent des pistes.",
};

export const dynamic = "force-dynamic";

/**
 * La relecture d'un carnet de contacts, avant qu'aucun n'entre dans le CRM.
 *
 * On arrive ici de deux façons : au retour de chez le fournisseur
 * (`?google=pret`, ou une autre issue de `config/contacts-import.ts`), ou depuis
 * l'écran des connecteurs, quand un carnet déjà lu attend (`?f=google`).
 *
 * ── Qui lit quoi ────────────────────────────────────────────────────────────
 *
 * ⚠️  Le carnet servi est celui de LA PERSONNE CONNECTÉE, et il n'y a aucun
 *     paramètre « de qui » : ni un collègue ni le Dirigeant ne peuvent ouvrir
 *     celui d'un autre (`lib/contacts/depot.ts` filtre sur la personne).
 *
 * L'issue lue dans l'adresse n'est qu'un mot de notre liste : elle choisit une
 * phrase, jamais ce qui est affiché du carnet.
 */
export default async function RelectureDesContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  // Sans l'écran des pistes, il n'y aurait nulle part où mettre ces contacts.
  if (!(await pistesOuvertesA(session))) redirect("/ia/connecteurs");

  const q = await searchParams;
  const mot = (cle: string) => (typeof q[cle] === "string" ? (q[cle] as string).slice(0, 40) : undefined);

  // Le fournisseur dont on revient ; à défaut celui qu'on a demandé ; à défaut
  // le carnet le plus récent qui attend.
  const deRetour = FOURNISSEURS.find((f) => mot(f) !== undefined);
  const demande = mot("f");
  let fournisseur: Fournisseur | undefined = deRetour ?? (estUnFournisseur(demande) ? demande : undefined);
  if (!fournisseur) fournisseur = (await carnetsEnAttente(session.tenantId, session.userId))[0]?.fournisseur;

  const [carnet, ouverts] = await Promise.all([
    fournisseur ? carnetDe(session.tenantId, session.userId, fournisseur) : null,
    // De quoi proposer le geste suivant quand il n'y a rien à trier : relire, ou réessayer.
    fournisseursDeContacts(session.tenantId),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/ia/connecteurs" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted hover:text-ink">
        <ArrowLeft className="size-3.5" />
        Connecteurs
      </Link>
      <PageHeader title="Choisir mes contacts" description="Touchez ceux qui deviennent des pistes de votre CRM. Les autres ne sont gardés nulle part." />
      <RelectureDuCarnet carnet={carnet} ouverts={ouverts} retour={deRetour ? { fournisseur: deRetour, issue: mot(deRetour) ?? "" } : null} />
    </div>
  );
}
