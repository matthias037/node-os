"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, MailCheck, Send, TriangleAlert } from "lucide-react";
import { Carte, EnTetePage, useLectureAdmin } from "@/components/admin/briques";
import { NewsletterPanneau } from "@/components/admin/newsletter-panneau";
import { Button } from "@/components/erp/button";

/**
 * La communication : la lettre d'information, et la boîte d'envoi qui la
 * porte.
 *
 * ── Pourquoi la boîte d'envoi est sur cette page ────────────────────────────
 *
 * Une boîte se règle une fois, à froid, et la première invitation part des
 * semaines plus tard. Entre les deux, rien ne dit si le mot de passe est bon
 * ni si l'expéditeur est accepté. L'essai part vers l'adresse de l'exploitant
 * connecté — jamais vers une adresse choisie, une route d'envoi paramétrable
 * serait un relais ouvert.
 *
 * ── Une boîte par famille de messages ───────────────────────────────────────
 *
 * Les notifications, la facturation et la lettre d'information peuvent partir
 * chacune de sa boîte (`lib/mail/familles.ts`). L'écran dit d'où part chaque
 * famille, et l'essai part de CHAQUE boîte : c'est la seule façon de voir
 * qu'une seule des trois est refusée.
 */

interface Diagnostic {
  configuration: { ok: boolean; detail: string };
  connexion: {
    ok?: boolean;
    detail?: string;
    boites?: { adresse: string; ok: boolean; detail: string }[];
  } | null;
  familles?: { famille: string; libelle: string; messages: string; adresse: string; probleme?: string }[];
}

export function CommunicationPanneau() {
  const diagnostic = useLectureAdmin<Diagnostic>("/api/admin/mail-test");
  const [essai, setEssai] = useState<{ enCours: boolean; resultat: string | null; ok: boolean }>({
    enCours: false,
    resultat: null,
    ok: false,
  });

  async function envoyerEssai() {
    setEssai({ enCours: true, resultat: null, ok: false });
    const r = await fetch("/api/admin/mail-test", { method: "POST" }).catch(() => null);
    const b = (await r?.json().catch(() => null)) as {
      destinataire?: string;
      message?: string;
      essais?: { adresse: string; ok: boolean }[];
    } | null;
    if (r?.ok) {
      const nombre = b?.essais?.length ?? 1;
      setEssai({
        enCours: false,
        ok: true,
        resultat:
          nombre > 1
            ? `${nombre} messages d'essai envoyés à ${b?.destinataire ?? "votre adresse"}, un par boîte d'envoi.`
            : `Message d'essai envoyé à ${b?.destinataire ?? "votre adresse"}.`,
      });
    } else {
      setEssai({ enCours: false, ok: false, resultat: b?.message ?? "L'envoi d'essai a échoué." });
    }
  }

  const config = diagnostic.data?.configuration;
  const connexion = diagnostic.data?.connexion;
  const familles = diagnostic.data?.familles ?? [];
  // Ce que le serveur d'envoi a répondu pour cette boîte — inconnu tant que
  // l'essai de connexion n'a pas eu lieu (transport sans authentification).
  const acceptee = (adresse: string) => connexion?.boites?.find((b) => b.adresse === adresse);

  return (
    <>
      <EnTetePage
        titre="Communication"
        description="Écrire aux inscrits. C'est la seule page de l'exploitation qui AGIT : elle expédie de vrais messages à de vraies personnes."
      />

      <Carte
        titre="Boîte d'envoi de la plateforme"
        icone={<MailCheck className="size-4" />}
        action={
          <Button variant="secondary" icon={Send} disabled={essai.enCours || !config?.ok} onClick={() => void envoyerEssai()}>
            {essai.enCours ? "Envoi…" : "M'envoyer un essai"}
          </Button>
        }
      >
        {diagnostic.erreur ? (
          <p className="text-[13px] text-ink-faint">{diagnostic.erreur}</p>
        ) : !diagnostic.data ? (
          <p className="flex items-center gap-2 text-[13px] text-ink-muted">
            <Loader2 className="size-4 animate-spin" />
            Vérification…
          </p>
        ) : (
          <ul className="space-y-2 text-[13px]">
            <Ligne ok={config?.ok ?? false} libelle="Configuration" detail={config?.detail ?? ""} />
            {connexion ? (
              <Ligne ok={Boolean(connexion.ok)} libelle="Connexion au serveur d'envoi" detail={connexion.detail ?? (connexion.ok ? "le serveur répond" : "le serveur ne répond pas")} />
            ) : null}
            {familles.map((f) => {
              const boite = acceptee(f.adresse);
              return (
                <Ligne
                  key={f.famille}
                  ok={!f.probleme && (boite ? boite.ok : true)}
                  libelle={`${f.libelle} : ${f.adresse}`}
                  detail={f.probleme ?? (boite && !boite.ok ? boite.detail : f.messages)}
                />
              );
            })}
          </ul>
        )}
        {essai.resultat ? (
          <p className={`mt-3 flex items-start gap-2 text-[13px] ${essai.ok ? "text-[var(--color-ok)]" : "text-[var(--color-danger)]"}`}>
            {essai.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
            {essai.resultat}
          </p>
        ) : null}
      </Carte>

      <NewsletterPanneau />
    </>
  );
}

function Ligne({ ok, libelle, detail }: { ok: boolean; libelle: string; detail: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
      ) : (
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
      )}
      <span>
        <span className="font-medium text-ink">{libelle}</span>
        {detail ? <span className="text-ink-muted"> — {detail}</span> : null}
      </span>
    </li>
  );
}
