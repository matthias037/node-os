"use client";

import { useState, useSyncExternalStore } from "react";
import { AlertCircle, Check, ChevronDown, FlaskConical, Link2, Power, RefreshCw, ShieldCheck, Unlink, X } from "lucide-react";

import { Button } from "@/components/erp/button";
import { GoogleCalendarIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import { ChampACopier, Message, Pastille, QuestionEnPlace, Repli, type Retour } from "@/components/ia/connecteurs-kit";
import { estApplicationBureau } from "@/config/bureau";
import { TEXTES_DES_COMPTES } from "@/config/comptes-agenda";
import type { SourceAgendaId } from "@/config/connecteurs";
import type { EtatCompteAgenda, EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import type { EtapeDeSonde } from "@/lib/agenda/sonde";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { NOM_DU_CALENDRIER } from "@/lib/comptes-relies/fournisseurs";
import { phraseDIssue, quand } from "@/lib/connecteurs/affichage";
import { reliePourAutreChose, type TonDeBranchement } from "@/lib/connecteurs/vue-densemble";

/**
 * Le compte d'une personne chez Microsoft 365 ou chez Google, dans le panneau
 * « Votre agenda » : relier, lire ce que la dernière mise à jour a fait,
 * arrêter, délier.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA MÊME RÈGLE QUE LE RESTE DE L'ÉCRAN : RIEN N'EST DIT « RELIÉ » SUR PAROLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Une fois le compte relié, ce bloc ne dit pas « Branché ». Il dit ce que la
 * dernière passe a FAIT, et quand : « 12 échéances à jour dans votre calendrier,
 * le 06/10/2026 à 15:02 ». Et quand elle n'a pas pu — liaison refusée par le
 * fournisseur, calendrier supprimé, compte sans boîte — il le dit dans les mêmes
 * mots, avec le geste qui répare. Sa pastille suit la même preuve : elle n'est
 * verte que si la dernière passe a abouti.
 *
 * ── Un seul bloc pour les deux fournisseurs ─────────────────────────────────
 *
 * Ce qui les distingue vraiment est dit dans `config/comptes-agenda.ts` : chez
 * Microsoft l'administrateur de l'organisation approuve d'abord, et le bloc
 * l'annonce AVANT le clic, avec le lien à lui transmettre ; chez Google chacun
 * consent pour soi.
 *
 * ⚠️  Ce composant n'apparaît que si la liaison est OUVERTE à l'espace
 *     (`etat.ouvert`). Fermée, il n'y a pas de bouton : c'est « Pas encore » qui
 *     en parle.
 */
export function BlocCompteAgenda({
  etat,
  surEtats,
  retour: issueDuRetour,
  cochees,
}: {
  etat: EtatCompteAgenda;
  /** Chaque geste rend l'état des DEUX comptes : les cases de l'agenda valent pour tous. */
  surEtats: (apres: EtatsDesComptes) => void;
  /** L'issue du parcours chez le fournisseur, lue dans l'adresse au retour. */
  retour?: string;
  /** Ce que la personne a coché dans « Ce que vous voulez y voir ». */
  cochees: ReadonlySet<SourceAgendaId>;
}) {
  const { fournisseur, compte, miroir } = etat;
  const textes = TEXTES_DES_COMPTES[fournisseur];
  const base = `/api/comptes-agenda/${fournisseur}`;

  const [occupe, setOccupe] = useState<string | null>(null);
  const [retour, setRetour] = useState<Retour | undefined>(() => phraseDIssue(textes.retours, issueDuRetour));
  const [sonde, setSonde] = useState<EtapeDeSonde[] | null>(null);
  const [question, setQuestion] = useState<"couper" | "delier" | null>(null);
  // Su seulement dans le navigateur : au rendu du serveur, le bouton est proposé.
  // Rien à écouter — l'agent utilisateur ne change pas en cours de route.
  const dansLeBureau = useSyncExternalStore(
    () => () => undefined,
    () => estApplicationBureau(navigator.userAgent),
    () => false,
  );

  // Relié pour AUTRE CHOSE — l'envoi d'e-mails, le rangement des documents :
  // pour l'agenda, ce compte n'est pas relié, et rien n'y est en défaut. Sans
  // cette distinction, qui relie son Drive lirait ici « autorisation
  // manquante » pour un agenda qu'il n'a jamais demandé.
  const ailleurs = reliePourAutreChose(etat);
  const rompue = Boolean(compte?.rompue);
  const relie = Boolean(compte) && !rompue && !ailleurs;
  const Icone = fournisseur === "microsoft" ? OutlookIcon : GoogleCalendarIcon;
  // Le fournisseur refuse son écran de connexion dans la fenêtre d'une application.
  const horsNavigateur = textes.navigateurSeulement && dansLeBureau;

  const agir = async (nom: string, chemin: string, corps?: unknown) => {
    setOccupe(nom);
    setRetour(undefined);
    setQuestion(null);
    try {
      const res = await fetch(`${base}/${chemin}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps ?? {}),
      });
      if (!res.ok) throw await toApiError(res);
      const lu = (await res.json()) as { comptes: EtatsDesComptes; message?: string; sonde?: EtapeDeSonde[] };
      surEtats(lu.comptes);
      if (lu.sonde) setSonde(lu.sonde);
      if (lu.message) setRetour({ ton: "ok", texte: lu.message });
    } catch (err) {
      setRetour({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setOccupe(null);
    }
  };

  // Une navigation, pas un appel : le navigateur part chez le fournisseur.
  const relier = () => {
    setOccupe("relier");
    window.location.assign(`${base}/relier`);
  };

  const passe = quand(miroir?.dernierePasseLe);
  const enDefaut = Boolean(miroir && miroir.echecsDeSuite > 0);
  const calendrier = `« ${NOM_DU_CALENDRIER} »`;

  // Le mot de la pastille : le même vocabulaire que les tuiles du haut de l'écran.
  const pastille: { ton: TonDeBranchement; libelle: string } = rompue
    ? { ton: "attention", libelle: "Liaison à refaire" }
    : !compte || ailleurs
      ? { ton: "neutre", libelle: "Non relié" }
      : !etat.agendaAccorde
        ? { ton: "attention", libelle: "Autorisation manquante" }
        : !miroir?.actif
          ? { ton: miroir?.arretMotif ? "attention" : "neutre", libelle: "Arrêté" }
          : enDefaut
            ? { ton: "attention", libelle: "Dernier essai refusé" }
            : passe
              ? { ton: "ok", libelle: "À jour" }
              : { ton: "info", libelle: "Première mise à jour en cours" };

  return (
    <div id={`compte-${fournisseur}`} className="scroll-mt-24 space-y-4 border-t border-line pt-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
          <Icone className="size-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-sm font-semibold text-ink">{textes.titre}</p>
            <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>
          </div>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {`Vos échéances s'écrivent dans un calendrier ${calendrier} de ${textes.votreAgenda}, mis à jour toutes les cinq minutes.`}
          </p>
        </div>
      </div>

      <Message retour={retour} />

      {relie && compte ? (
        <>
          {/* ── La preuve que cela fonctionne ───────────────────────────────
              Ce qui remplace le « Branché » d'autrefois : ce que la dernière
              passe a fait, datée — ou pourquoi elle n'a rien pu faire. */}
          {!etat.agendaAccorde ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
              <span>
                {textes.avecApprobation
                  ? `${textes.compte} n'a pas accordé à NØDE OS l'accès à l'agenda de ce compte. Faites approuver NØDE OS par l'administrateur de votre ${textes.compte} (lien ci-dessous), puis reliez de nouveau votre compte.`
                  : `${textes.compte} n'a pas accordé à NØDE OS l'accès à l'agenda de ce compte. Reliez-le de nouveau, en laissant cochée l'autorisation de l'agenda.`}
              </span>
            </p>
          ) : miroir?.actif ? (
            passe && !enDefaut ? (
              <p className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" strokeWidth={3} />
                <span>{`Dernière mise à jour ${passe} : ${miroir.dernierDetail ?? "faite."}`}</span>
              </p>
            ) : passe ? (
              <p className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
                <span>{`Dernier essai ${passe} : ${miroir.dernierDetail ?? "il n'a pas abouti."}`}</span>
              </p>
            ) : (
              <p className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-blue-600" />
                <span>
                  {
                    "La première mise à jour est en cours. Rechargez cette page dans une minute : vous y lirez combien d'échéances ont été écrites dans votre agenda."
                  }
                </span>
              </p>
            )
          ) : (
            <p
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13px] leading-relaxed text-ink ${
                miroir?.arretMotif ? "border-amber-200 bg-amber-50" : "border-line bg-surface-2"
              }`}
            >
              <AlertCircle className={`mt-0.5 size-4 shrink-0 ${miroir?.arretMotif ? "text-[var(--color-warn)]" : "text-ink-faint"}`} />
              <span>{miroir?.arretMotif ?? `La mise à jour de ${textes.votreAgenda} est arrêtée.`}</span>
            </p>
          )}

          <p className="text-[13px] leading-relaxed text-ink-muted">
            {"Relié à "}
            <strong className="font-medium text-ink">{compte.compte}</strong>
            {quand(compte.relieLe) ? ` depuis ${quand(compte.relieLe)}.` : "."}
          </p>

          {question === "couper" ? (
            <QuestionEnPlace
              question="Arrêter la mise à jour ?"
              precision={`Vos échéances seront retirées de ${textes.votreAgenda}.`}
              libelleOui="Oui, arrêter"
              occupe={occupe !== null}
              surNon={() => setQuestion(null)}
              surOui={() => void agir("couper", "agenda", { action: "couper" })}
            />
          ) : question === "delier" ? (
            <QuestionEnPlace
              question={`Délier votre compte ${textes.compte} ?`}
              precision={`Vos échéances seront retirées de ${textes.votreAgenda}, et NØDE OS n'y aura plus accès.`}
              libelleOui="Oui, délier"
              danger
              occupe={occupe !== null}
              surNon={() => setQuestion(null)}
              surOui={() => void agir("delier", "delier")}
            />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {etat.agendaAccorde && miroir?.actif ? (
                <>
                  <Button icon={RefreshCw} disabled={occupe !== null} onClick={() => void agir("maintenant", "agenda", { action: "maintenant" })}>
                    {occupe === "maintenant" ? "Mise à jour…" : "Mettre à jour maintenant"}
                  </Button>
                  <Button variant="ghost" icon={Power} disabled={occupe !== null} onClick={() => setQuestion("couper")}>
                    Arrêter
                  </Button>
                </>
              ) : etat.agendaAccorde ? (
                <Button
                  variant="primary"
                  icon={RefreshCw}
                  disabled={occupe !== null || cochees.size === 0}
                  onClick={() => void agir("activer", "agenda", { action: "activer", sources: [...cochees] })}
                >
                  {occupe === "activer" ? "Mise à jour…" : `Remettre mes échéances dans ${textes.agenda}`}
                </Button>
              ) : (
                <Button variant="primary" icon={RefreshCw} disabled={occupe !== null || horsNavigateur} onClick={relier}>
                  Relier de nouveau
                </Button>
              )}
              <Button variant="ghost" icon={Unlink} disabled={occupe !== null} onClick={() => setQuestion("delier")}>
                Délier mon compte
              </Button>
            </div>
          )}

          <Repli titre="Bon à savoir">
            <ul className="space-y-1.5 text-[13px] leading-relaxed text-ink-muted">
              <li>
                <strong className="font-medium text-ink">Dans un calendrier à part.</strong>
                {` NØDE OS n'écrit que dans ${calendrier}, et n'y touche qu'à ce qu'il a lui-même écrit. Cette mise à jour ne lit pas vos rendez-vous. ${textes.ou}`}
              </li>
              <li>
                <strong className="font-medium text-ink">À sens unique.</strong>
                {` Ce que vous déplacez ou supprimez dans ${textes.agenda} ne revient pas ici : une échéance se règle dans NØDE OS.`}
              </li>
              <li>
                <strong className="font-medium text-ink">Un seul chemin par agenda.</strong>
                {` Si le lien d'abonnement ci-dessous est aussi ajouté à ${textes.votreAgenda}, chaque échéance y apparaîtra deux fois : gardez l'un ou l'autre.`}
              </li>
            </ul>
          </Repli>
        </>
      ) : (
        <>
          {rompue && compte ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
              <span>
                <strong className="font-medium">{compte.compte}</strong>
                {` — ${compte.erreur ?? "la liaison ne fonctionne plus. Reliez de nouveau votre compte."}`}
              </span>
            </p>
          ) : null}

          {ailleurs && compte && !rompue ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-[13px] leading-relaxed text-ink">
              <Link2 className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <span>
                <strong className="font-medium">{compte.compte}</strong>
                {" est déjà relié pour autre chose. Reliez-le aussi pour votre agenda : ce qui fonctionne déjà le restera."}
              </span>
            </p>
          ) : null}

          {/* Montré aux seuls espaces qui éprouvent la liaison : ce qu'il faut
              savoir de l'écran du fournisseur tant qu'elle est à l'essai. */}
          {etat.enEssai && textes.pendantLEssai ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-dashed border-line-strong px-4 py-3 text-[13px] leading-relaxed text-ink-muted">
              <FlaskConical className="mt-0.5 size-4 shrink-0 text-ink-muted" />
              <span>{textes.pendantLEssai}</span>
            </p>
          ) : null}

          {horsNavigateur ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-[13px] leading-relaxed text-ink">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <span>
                {`${textes.compte} refuse d'afficher son écran de connexion dans une application. Ouvrez NØDE OS dans votre navigateur pour relier votre compte : il le restera ensuite ici aussi.`}
              </span>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" icon={Link2} disabled={occupe !== null || cochees.size === 0} onClick={relier}>
                {occupe === "relier" ? "Ouverture…" : rompue ? "Relier de nouveau" : `Relier mon compte ${textes.compte}`}
              </Button>
              {rompue ? (
                <Button variant="ghost" icon={Unlink} disabled={occupe !== null} onClick={() => void agir("delier", "delier")}>
                  Retirer la liaison
                </Button>
              ) : null}
            </div>
          )}

          <Repli titre="Ce que NØDE OS fait dans votre compte">
            <div className="space-y-1.5 text-[13px] leading-relaxed text-ink-muted">
              <p>{textes.acces}</p>
              <p>{`${textes.ou} ${textes.quelsComptes}`}</p>
            </div>
          </Repli>
        </>
      )}

      {/* ── L'essai technique ─────────────────────────────────────────────────
          Réservé aux espaces où la liaison s'éprouve encore (`etat.enEssai`) :
          c'est l'outil de qui vérifie que le fournisseur répond bien comme le
          code le suppose, avant d'ouvrir la fonction aux clients. */}
      {relie && etat.enEssai && etat.agendaAccorde ? (
        <details className="group/essai rounded-xl border border-dashed border-line-strong px-4 py-3" open={sonde !== null}>
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-ink [&::-webkit-details-marker]:hidden">
            <FlaskConical className="size-4 text-ink-muted" />
            <span className="flex-1">Essai technique de la liaison</span>
            <ChevronDown className="size-3.5 text-ink-muted transition-transform duration-200 group-open/essai:rotate-180" />
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {`NØDE OS crée un calendrier d'essai dans ${textes.votreAgenda}, y écrit un événement, le retrouve, le modifie, le supprime, puis supprime le calendrier. Une dizaine de secondes, et rien d'autre n'est touché.`}
            </p>
            <Button
              icon={FlaskConical}
              disabled={occupe !== null}
              onClick={() => {
                setSonde(null);
                void agir("sonde", "agenda", { action: "sonde" });
              }}
            >
              {occupe === "sonde" ? "Essai en cours…" : sonde ? "Relancer l'essai" : "Lancer l'essai"}
            </Button>
            {sonde ? (
              <ol className="space-y-1.5">
                {sonde.map((e, i) => (
                  <li
                    key={`${i}-${e.nom}`}
                    className="animate-rise flex items-start gap-2 text-[13px] leading-relaxed"
                    style={{ "--delay": `${i * 45}ms` } as React.CSSProperties}
                  >
                    {e.ok ? (
                      <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" strokeWidth={3} />
                    ) : (
                      <X className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" strokeWidth={3} />
                    )}
                    <span>
                      <span className="font-medium text-ink">{`${e.nom}.`}</span> <span className="text-ink-muted">{e.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        </details>
      ) : null}

      {/* ── L'accord de l'administrateur (Microsoft 365) ──────────────────────
          Dit AVANT le clic : c'est ce bloc qu'un salarié montre à son Dirigeant
          quand Microsoft lui répond « Approbation requise ». Une fois la
          personne reliée, il se fait discret — elle n'en a plus besoin pour
          elle, mais peut encore en avoir besoin pour un collègue. */}
      {!textes.avecApprobation ? null : relie ? (
        <Repli titre="Un collègue n'arrive pas à relier le sien ?">
          <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3">
            <Approbation etat={etat} />
          </div>
        </Repli>
      ) : (
        <details className="group/accord rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <summary className="flex cursor-pointer list-none items-start gap-2 text-[13px] leading-relaxed text-ink [&::-webkit-details-marker]:hidden">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            <span className="min-w-0 flex-1">{"L'administrateur de votre Microsoft 365 doit d'abord approuver NØDE OS, une fois pour tous."}</span>
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-ink-muted">
              Comment faire
              <ChevronDown className="size-3.5 transition-transform duration-200 group-open/accord:rotate-180" />
            </span>
          </summary>
          <div className="animate-fade mt-3 space-y-2">
            <Approbation etat={etat} />
          </div>
        </details>
      )}
    </div>
  );
}

/** Qui doit approuver, comment, et le lien à lui transmettre. */
function Approbation({ etat }: { etat: EtatCompteAgenda }) {
  const approuve = quand(etat.approuveLe);
  return (
    <>
      {approuve ? (
        <p className="flex items-start gap-2 text-[13px] leading-relaxed text-ink">
          <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" strokeWidth={3} />
          <span>{`Approbation enregistrée ${approuve} : chacun peut relier son compte.`}</span>
        </p>
      ) : (
        <p className="text-[13px] leading-relaxed text-ink-muted">
          {
            "Microsoft réserve à l'administrateur de chaque organisation le droit d'ouvrir les agendas à un logiciel. C'est souvent la personne qui a acheté vos licences, ou votre prestataire informatique. Il approuve une fois, pour toute l'entreprise."
          }
        </p>
      )}
      <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-ink-muted">
        <li>
          <strong className="font-medium text-ink">{"C'est vous :"}</strong>
          {" cliquez sur « Relier », puis cochez, sur l'écran de Microsoft, la case de consentement « pour le compte de votre organisation ». Vos collègues n'auront plus rien à approuver."}
        </li>
        <li>
          <strong className="font-medium text-ink">{"C'est quelqu'un d'autre :"}</strong>
          {" transmettez-lui ce lien. Il n'a pas besoin de compte NØDE OS, et le lien reste valable trente jours."}
        </li>
      </ul>
      {etat.lienDApprobation ? (
        <ChampACopier valeur={etat.lienDApprobation} libelle="Lien d'approbation à transmettre à l'administrateur Microsoft 365" />
      ) : (
        <p className="text-[13px] leading-relaxed text-[var(--color-warn)]">
          {"Le lien d'approbation n'a pas pu être préparé. Rechargez la page ; si cela se reproduit, écrivez-nous depuis le support."}
        </p>
      )}
    </>
  );
}
