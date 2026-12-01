"use client";

import { useState } from "react";
import { AlertCircle, ArrowUpRight, CalendarDays, Check, Power, RefreshCw } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { BlocCompteAgenda } from "@/components/ia/compte-agenda";
import { GoogleCalendarIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import { CarteACocher, ChampACopier, DEGRADES, Message, QuestionEnPlace, Repli, TuileDegrade, type Retour } from "@/components/ia/connecteurs-kit";
import type { SourceAgendaId } from "@/config/connecteurs";
import type { EtatAgenda } from "@/lib/agenda/etat";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { quand } from "@/lib/connecteurs/affichage";

/**
 * Le panneau « Votre agenda » : ce qu'on veut y voir, puis où le voir.
 *
 * Deux chemins mènent les mêmes échéances au même endroit : le compte relié
 * (Microsoft 365, Google — là où la liaison est ouverte à l'espace) et le lien
 * d'abonnement, que tout agenda sait lire. Une seule question — « ce que vous
 * voulez y voir » — vaut pour les deux.
 *
 * ── La preuve, pas la promesse ──────────────────────────────────────────────
 *
 * Un abonnement d'agenda échoue en silence : l'agenda d'en face ne prévient pas
 * quand il cesse de lire. Le bandeau vert « Lu pour la dernière fois… » est la
 * seule chose qui distingue « branché » de « collé quelque part », et la tuile
 * du haut de l'écran ne passe au vert qu'avec lui.
 *
 * L'état est tenu par l'écran (`Connecteurs`), pas ici : la tuile « Votre
 * agenda » doit changer au moment même où ce panneau change.
 */
export function BlocAgenda({
  etat,
  surEtat,
  comptes,
  surComptes,
  retours,
}: {
  etat: EtatAgenda;
  surEtat: (apres: EtatAgenda) => void;
  comptes: EtatsDesComptes;
  surComptes: (apres: EtatsDesComptes) => void;
  /** L'issue d'un parcours chez un fournisseur, lue dans l'adresse au retour. */
  retours: Partial<Record<Fournisseur, string>>;
}) {
  // Les comptes qu'on peut relier dans cet espace, dans l'ordre de l'écran.
  const ouverts = FOURNISSEURS.map((f) => comptes[f]).filter((c) => c.ouvert);
  const unCompteOuvert = ouverts.length > 0;
  const [occupe, setOccupe] = useState<string | null>(null);
  const [retour, setRetour] = useState<Retour>();
  const [question, setQuestion] = useState<"renouveler" | "couper" | null>(null);
  // Ce que la personne coche AVANT de créer son lien.
  const [choix, setChoix] = useState<Set<SourceAgendaId>>(() => new Set(etat.ouvertes.filter((s) => !s.dirigeant).map((s) => s.cle)));

  const { abonnement, liens, ouvertes } = etat;
  const enService = Boolean(abonnement?.actif && liens);

  const agir = async (action: "activer" | "sources" | "renouveler" | "couper", sources?: SourceAgendaId[], dit?: string) => {
    setOccupe(action);
    setRetour(undefined);
    setQuestion(null);
    try {
      const res = await fetch("/api/connecteurs/agenda", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sources ? { action, sources } : { action }),
      });
      if (!res.ok) throw await toApiError(res);
      const corps = (await res.json()) as { agenda: EtatAgenda; comptes?: EtatsDesComptes };
      surEtat(corps.agenda);
      if (corps.comptes) surComptes(corps.comptes);
      if (dit) setRetour({ ton: "ok", texte: dit });
    } catch (err) {
      setRetour({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setOccupe(null);
    }
  };

  // ── Les cases valent pour les DEUX chemins ────────────────────────────────
  //
  // Qu'elles arrivent par le lien d'abonnement ou par un compte relié, ce sont
  // les mêmes échéances : une seule question, un seul jeu de cases. Tant que
  // rien n'est en place, le choix reste dans la page.
  const reglees = abonnement?.sources ?? ouverts.find((c) => c.miroir)?.miroir?.sources ?? null;

  const basculer = (cle: SourceAgendaId, coche: boolean) => {
    if (!reglees) {
      setChoix((avant) => {
        const apres = new Set(avant);
        if (coche) apres.add(cle);
        else apres.delete(cle);
        return apres;
      });
      return;
    }
    const apres = new Set(reglees);
    if (coche) apres.add(cle);
    else apres.delete(cle);
    void agir("sources", [...apres]);
  };

  const cochees = new Set<SourceAgendaId>(reglees ?? choix);
  const lecture = quand(abonnement?.derniereLectureLe);

  return (
    <Section>
      <div className="space-y-6">
        <div className="group flex items-start gap-3.5">
          <TuileDegrade degrade={DEGRADES.agenda} icone={CalendarDays} />
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-ink">Vos échéances dans votre agenda</h2>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">
              {"Vos relances, vos tâches et vos congés s'affichent là où vous regardez déjà : Google Agenda, Outlook ou le Calendrier d'Apple."}
            </p>
          </div>
        </div>

        <Message retour={retour} />

        {ouvertes.length === 0 ? (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-ink-muted">
            {"Aucun des écrans qui alimentent l'agenda ne vous est ouvert pour l'instant : il n'y aurait rien à y mettre."}
          </p>
        ) : (
          <>
            <fieldset disabled={occupe !== null} className="min-w-0">
              <legend className="mb-2.5 text-[13px] font-semibold text-ink">Ce que vous voulez y voir</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ouvertes.map((s) => (
                  <CarteACocher
                    key={s.cle}
                    titre={s.libelle}
                    detail={s.detail}
                    coche={cochees.has(s.cle)}
                    inactif={occupe !== null}
                    surChangement={(coche) => basculer(s.cle, coche)}
                  />
                ))}
              </div>
            </fieldset>

            {ouverts.map((compte) => (
              <BlocCompteAgenda key={compte.fournisseur} etat={compte} surEtats={surComptes} retour={retours[compte.fournisseur]} cochees={cochees} />
            ))}

            {enService && liens ? (
              <div className="space-y-4 border-t border-line pt-5">
                <p className="text-[13px] font-semibold text-ink">
                  {unCompteOuvert ? "Ou par un lien d'abonnement — Calendrier d'Apple, tout autre agenda" : "Ajoutez-le à votre agenda, d'un clic"}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <TuileAgenda href={liens.google} nom="Google Agenda" logo={<GoogleCalendarIcon className="size-5" />} />
                  <TuileAgenda href={liens.outlookProfessionnel} nom="Outlook" precision="Compte professionnel" logo={<OutlookIcon className="size-5" />} />
                  <TuileAgenda href={liens.outlookPersonnel} nom="Outlook" precision="Compte personnel" logo={<OutlookIcon className="size-5" />} />
                  <TuileAgenda href={liens.webcal} nom="Calendrier d'Apple" logo={<CalendarDays className="size-5 text-ink-muted" />} memeOnglet />
                </div>

                {/* ── La preuve que cela fonctionne ──────────────────────────
                    Un abonnement d'agenda échoue en silence : l'agenda d'en
                    face ne prévient pas quand il cesse de lire. Ce bandeau est
                    la seule chose qui distingue « relié » de « collé quelque
                    part ». */}
                {lecture ? (
                  <p className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
                    <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" strokeWidth={3} />
                    <span>
                      {`Lu pour la dernière fois ${lecture} par ${abonnement?.dernierLecteur ?? "une application d'agenda"}${
                        abonnement && abonnement.lectures > 1 ? ` — ${abonnement.lectures} lectures en tout.` : "."
                      }`}
                    </span>
                  </p>
                ) : (
                  <p className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-blue-600" />
                    <span>
                      {
                        "Aucun agenda n'a encore lu ce lien. Une fois ajouté, la première lecture a lieu dans les minutes qui suivent : rechargez cette page pour la voir apparaître ici."
                      }
                    </span>
                  </p>
                )}

                <div className="space-y-2.5">
                  <Repli titre="Un autre agenda ? Copiez le lien">
                    <div className="space-y-2">
                      <p className="text-[13px] leading-relaxed text-ink-muted">
                        {"Votre agenda vous demande de confirmer : rien n'y est ajouté sans vous. Collez ce lien là où il propose de s'abonner « par URL » :"}
                      </p>
                      <ChampACopier valeur={liens.https} libelle="Lien d'abonnement de votre agenda" />
                    </div>
                  </Repli>
                  <Repli titre="Bon à savoir">
                    <ul className="space-y-1.5 text-[13px] leading-relaxed text-ink-muted">
                      <li>
                        <strong className="font-medium text-ink">À sens unique.</strong>
                        {" De NØDE OS vers votre agenda : ce que vous y modifiez ne revient pas ici."}
                      </li>
                      <li>
                        <strong className="font-medium text-ink">{"C'est votre agenda qui décide quand il relit."}</strong>
                        {" Plusieurs fois par jour chez Apple et Outlook, parfois une seule chez Google : une échéance créée à l'instant peut n'y apparaître que le lendemain."}
                      </li>
                      <li>
                        <strong className="font-medium text-ink">Sur téléphone,</strong>
                        {" Google Agenda ne sait pas s'abonner à un lien : faites-le une fois depuis un ordinateur, l'abonnement apparaît ensuite sur le téléphone."}
                      </li>
                      <li>
                        <strong className="font-medium text-ink">Gardez ce lien pour vous.</strong>
                        {" Qui l'a peut lire vos échéances. S'il a circulé, renouvelez-le : l'ancien cesse aussitôt de répondre."}
                      </li>
                    </ul>
                  </Repli>
                </div>

                {question === "renouveler" ? (
                  <QuestionEnPlace
                    question="Renouveler le lien ?"
                    precision="L'ancien cessera de fonctionner : il faudra ajouter le nouveau dans vos agendas."
                    libelleOui="Oui, renouveler"
                    occupe={occupe !== null}
                    surNon={() => setQuestion(null)}
                    surOui={() => void agir("renouveler", undefined, "Nouveau lien créé. L'ancien ne répond plus : ajoutez celui-ci à vos agendas.")}
                  />
                ) : question === "couper" ? (
                  <QuestionEnPlace
                    question="Couper l'abonnement ?"
                    precision="Vos agendas garderont leur dernière copie, sans plus la mettre à jour."
                    libelleOui="Oui, couper"
                    danger
                    occupe={occupe !== null}
                    surNon={() => setQuestion(null)}
                    surOui={() => void agir("couper", undefined, "Abonnement coupé : le lien ne répond plus.")}
                  />
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="ghost" icon={RefreshCw} disabled={occupe !== null} onClick={() => setQuestion("renouveler")}>
                      Renouveler le lien
                    </Button>
                    <Button variant="ghost" icon={Power} disabled={occupe !== null} onClick={() => setQuestion("couper")}>
                      {"Couper l'abonnement"}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 border-t border-line pt-5">
                {unCompteOuvert ? <p className="text-[13px] font-semibold text-ink">{"Ou par un lien d'abonnement — Calendrier d'Apple, tout autre agenda"}</p> : null}
                <Button
                  // Quand un compte à relier est proposé juste au-dessus, c'est lui le
                  // geste principal du panneau : une seule action « primary » par écran.
                  variant={unCompteOuvert ? "secondary" : "primary"}
                  icon={CalendarDays}
                  disabled={occupe !== null || cochees.size === 0}
                  visite="agenda-creer-lien"
                  onClick={() => void agir("activer", abonnement ? undefined : [...cochees])}
                >
                  {occupe === "activer" ? "Création…" : abonnement ? "Recréer mon lien d'agenda" : "Créer mon lien d'agenda"}
                </Button>
                <p className="text-[13px] leading-relaxed text-ink-muted">
                  {abonnement
                    ? "Votre abonnement est coupé. Le recréer donne un nouveau lien : l'ancien ne reprendra pas."
                    : "Vous obtenez un lien privé, à ajouter une fois à votre agenda. Il se met ensuite à jour tout seul."}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  );
}

/** Une tuile par agenda : son logo, son nom, et la flèche qui dit « cela s'ouvre ailleurs ». */
function TuileAgenda({
  href,
  nom,
  precision,
  logo,
  memeOnglet = false,
}: {
  href: string;
  nom: string;
  precision?: string;
  logo: React.ReactNode;
  /** Le lien `webcal://` ouvre l'application du poste : pas de nouvel onglet à ouvrir. */
  memeOnglet?: boolean;
}) {
  return (
    <a
      href={href}
      {...(memeOnglet ? {} : { target: "_blank", rel: "noreferrer" })}
      className="group/tuile flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_12px_28px_-14px_rgba(16,24,40,0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface">{logo}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{nom}</span>
        {precision ? <span className="block truncate text-xs text-ink-muted">{precision}</span> : null}
      </span>
      <ArrowUpRight className="size-4 shrink-0 text-ink-faint transition-[transform,color] duration-200 group-hover/tuile:-translate-y-0.5 group-hover/tuile:translate-x-0.5 group-hover/tuile:text-ink" />
    </a>
  );
}
