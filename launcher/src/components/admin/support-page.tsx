"use client";

import { EnTetePage } from "@/components/admin/briques";
import { SupportPanneau } from "@/components/admin/support-panneau";

/** La page Support : la file des demandes, telle que le panneau la sert. */
export function SupportPage() {
  return (
    <>
      <EnTetePage
        titre="Support"
        description="Les demandes des clients : en attente d'abord, puis en cours, puis résolues. Vous répondez ici, la réponse arrive dans leur espace."
      />
      <SupportPanneau />
    </>
  );
}
