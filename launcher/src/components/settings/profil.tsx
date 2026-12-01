"use client";

import { useRef, useState } from "react";
import { Camera, Check, KeyRound, Loader2, LogOut, Trash2, UserRound } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { COTE_PHOTO, adressePhoto } from "@/lib/compte/photo";
import { Section } from "@/components/erp/section";
import { Field, Input } from "@/components/erp/field";
import { FormActions, FormFull, FormGrid } from "@/components/erp/form-card";
import { Button } from "@/components/erp/button";
import { useAuth } from "@/components/auth/auth-provider";
import { toApiError, errorMessage } from "@/lib/api-errors";
import { changerMotDePasse, FrappeError } from "@/lib/erp/api";
import { controlerNouveauMotDePasse, initiales, nettoyerNom } from "@/lib/compte/profil";

/**
 * Le formulaire de « Mon profil » : le nom, le mot de passe, la session.
 *
 * ── Le mot de passe ne passe pas par nos serveurs ───────────────────────────
 *
 * Il va du navigateur à Frappe, avec la session de la personne : Frappe
 * vérifie l'ancien, applique sa politique de robustesse, et écrit le nouveau.
 * Le launcher n'en voit jamais la valeur — il n'a aucune raison de la voir.
 */

export interface ProfilInitial {
  fullName: string;
  email: string;
  role: string;
  entreprise: string;
  forfait: string;
  membreDepuis: string | null;
  photoVersion: string | null;
}

/**
 * Redimensionne l'image DANS LE NAVIGATEUR : un carré de 256 px, recadré au
 * centre, en JPEG. Une photo de téléphone pèse plusieurs mégaoctets ; ce qui
 * part ne pèse que quelques dizaines de kilo-octets, et le serveur refuse le
 * reste.
 */
async function redimensionner(fichier: File): Promise<string> {
  const image = await createImageBitmap(fichier);
  const cote = Math.min(image.width, image.height);
  const toile = document.createElement("canvas");
  toile.width = COTE_PHOTO;
  toile.height = COTE_PHOTO;
  const ctx = toile.getContext("2d");
  if (!ctx) throw new Error("Impossible de préparer l'image.");
  ctx.drawImage(
    image,
    (image.width - cote) / 2,
    (image.height - cote) / 2,
    cote,
    cote,
    0,
    0,
    COTE_PHOTO,
    COTE_PHOTO,
  );
  image.close();
  return toile.toDataURL("image/jpeg", 0.86);
}

const dateLongue = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function ProfilForm({ initial }: { initial: ProfilInitial }) {
  const { renommer, signOut, changerPhoto } = useAuth();

  // ── La photo ──────────────────────────────────────────────────────────────
  const [photoVersion, setPhotoVersion] = useState<string | null>(initial.photoVersion);
  const [photoEnCours, setPhotoEnCours] = useState(false);
  const [erreurPhoto, setErreurPhoto] = useState<string | null>(null);
  const fichierRef = useRef<HTMLInputElement>(null);

  async function envoyerPhoto(fichier: File) {
    setPhotoEnCours(true);
    setErreurPhoto(null);
    try {
      if (!fichier.type.startsWith("image/")) throw new Error("Choisissez une image (JPEG, PNG, WebP…).");
      const image = await redimensionner(fichier);
      const res = await fetch("/api/settings/profil/photo", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
      });
      if (!res.ok) throw await toApiError(res);
      const { version } = (await res.json()) as { version: string | null };
      setPhotoVersion(version);
      changerPhoto(version);
    } catch (err) {
      setErreurPhoto(errorMessage(err));
    } finally {
      setPhotoEnCours(false);
      if (fichierRef.current) fichierRef.current.value = "";
    }
  }

  async function retirerPhoto() {
    setPhotoEnCours(true);
    setErreurPhoto(null);
    try {
      const res = await fetch("/api/settings/profil/photo", { method: "DELETE" });
      if (!res.ok) throw await toApiError(res);
      setPhotoVersion(null);
      changerPhoto(null);
    } catch (err) {
      setErreurPhoto(errorMessage(err));
    } finally {
      setPhotoEnCours(false);
    }
  }

  // ── Le nom ────────────────────────────────────────────────────────────────
  const [reference, setReference] = useState(initial.fullName);
  const [nom, setNom] = useState(initial.fullName);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreurNom, setErreurNom] = useState<string | null>(null);
  const [nomEnregistre, setNomEnregistre] = useState(false);
  const nomPropre = nettoyerNom(nom);
  const nomModifie = nomPropre !== null && nomPropre !== reference;

  async function enregistrerNom() {
    if (!nomPropre) {
      setErreurNom("Indiquez votre nom, entre 2 et 100 caractères.");
      return;
    }
    setEnregistrement(true);
    setErreurNom(null);
    setNomEnregistre(false);
    try {
      const res = await fetch("/api/settings/profil", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: nomPropre }),
      });
      if (!res.ok) throw await toApiError(res);
      const { fullName } = (await res.json()) as { fullName: string };
      setReference(fullName);
      setNom(fullName);
      renommer(fullName);
      setNomEnregistre(true);
    } catch (err) {
      setErreurNom(errorMessage(err));
    } finally {
      setEnregistrement(false);
    }
  }

  // ── Le mot de passe ───────────────────────────────────────────────────────
  const [ancien, setAncien] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [autresAppareils, setAutresAppareils] = useState(false);
  const [changement, setChangement] = useState(false);
  const [erreurMdp, setErreurMdp] = useState<string | null>(null);
  const [mdpChange, setMdpChange] = useState(false);
  const controle = nouveau || confirmation ? controlerNouveauMotDePasse(nouveau, confirmation, ancien) : null;
  const pretMdp = Boolean(ancien) && Boolean(nouveau) && Boolean(confirmation) && controle === null;

  async function changer() {
    setChangement(true);
    setErreurMdp(null);
    setMdpChange(false);
    try {
      await changerMotDePasse(ancien, nouveau, autresAppareils);
      setAncien("");
      setNouveau("");
      setConfirmation("");
      setMdpChange(true);
    } catch (err) {
      setErreurMdp(err instanceof FrappeError ? err.message : "Le mot de passe n'a pas pu être changé.");
    } finally {
      setChangement(false);
    }
  }

  return (
    <div className="space-y-6">
      <Section title="Identité" description="Ce que vos collègues voient de vous dans NØDE OS.">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar
              src={adressePhoto(photoVersion)}
              initiales={initiales(nomPropre ?? reference, initial.email)}
              libelle={reference}
              className="size-20 text-2xl"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{reference}</p>
              <p className="truncate text-[13px] text-ink-muted">
                {initial.role} · {initial.entreprise}
              </p>
              {/* ⚠️  Le fichier ne part jamais tel quel : il est redimensionné
                      ici, en 256 px, avant d'être envoyé. */}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  ref={fichierRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label="Choisir une photo de profil"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void envoyerPhoto(f);
                  }}
                />
                <Button
                  variant="secondary"
                  icon={photoEnCours ? Loader2 : Camera}
                  disabled={photoEnCours}
                  onClick={() => fichierRef.current?.click()}
                >
                  {photoVersion ? "Changer la photo" : "Ajouter une photo"}
                </Button>
                {photoVersion ? (
                  <Button variant="ghost" icon={Trash2} disabled={photoEnCours} onClick={() => void retirerPhoto()}>
                    Retirer
                  </Button>
                ) : null}
              </div>
              {erreurPhoto ? <p className="mt-1.5 text-xs text-[var(--color-danger)]">{erreurPhoto}</p> : null}
            </div>
          </div>

          <FormGrid>
            <FormFull>
              <Field label="Nom complet" required error={erreurNom ?? undefined} hint="Prénom puis nom : c'est ainsi qu'il apparaît sur vos messages et vos documents.">
                {({ id, invalid }) => (
                  <Input
                    id={id}
                    invalid={invalid}
                    value={nom}
                    autoComplete="name"
                    onChange={(e) => {
                      setNom(e.target.value);
                      setNomEnregistre(false);
                    }}
                  />
                )}
              </Field>
            </FormFull>
            <Renseignement libelle="Adresse de connexion" valeur={initial.email} aide="Votre identifiant. Elle ne se change pas ici : demandez-le au support." />
            <Renseignement libelle="Rôle" valeur={initial.role} aide="Donné par le Dirigeant, depuis « Mon compte »." />
            <Renseignement libelle="Entreprise" valeur={initial.entreprise} aide={`Forfait ${initial.forfait}.`} />
            <Renseignement
              libelle="Membre depuis"
              valeur={initial.membreDepuis ? dateLongue.format(new Date(initial.membreDepuis)) : "—"}
            />
          </FormGrid>
        </div>
        <FormActions>
          {nomEnregistre ? (
            <span className="mr-auto inline-flex items-center gap-1.5 text-[13px] text-[var(--color-ok)]">
              <Check className="size-4" />
              Nom enregistré.
            </span>
          ) : null}
          <Button variant="primary" icon={enregistrement ? Loader2 : UserRound} disabled={!nomModifie || enregistrement} onClick={() => void enregistrerNom()}>
            {enregistrement ? "Enregistrement…" : "Enregistrer le nom"}
          </Button>
        </FormActions>
      </Section>

      <Section title="Mot de passe" description="Vérifié par NØDE OS avant d'être changé ; il ne quitte jamais votre navigateur pour un autre serveur que celui qui vous connecte.">
        <FormGrid>
          <FormFull>
            <Field label="Mot de passe actuel" required>
              {({ id, invalid }) => (
                <Input id={id} invalid={invalid} type="password" autoComplete="current-password" value={ancien} onChange={(e) => setAncien(e.target.value)} />
              )}
            </Field>
          </FormFull>
          <Field label="Nouveau mot de passe" required hint="Au moins 8 caractères. Une phrase que vous seul connaissez vaut mieux qu'un mot compliqué.">
            {({ id, invalid }) => (
              <Input id={id} invalid={invalid} type="password" autoComplete="new-password" value={nouveau} onChange={(e) => setNouveau(e.target.value)} />
            )}
          </Field>
          <Field label="Confirmation" required error={controle ?? undefined}>
            {({ id, invalid }) => (
              <Input id={id} invalid={invalid} type="password" autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            )}
          </Field>
          <FormFull>
            <label className="flex items-center gap-2 text-[13px] text-ink-muted">
              <input
                type="checkbox"
                checked={autresAppareils}
                onChange={(e) => setAutresAppareils(e.target.checked)}
                className="size-4 rounded border-line accent-[var(--color-accent)]"
              />
              Me déconnecter de mes autres appareils
            </label>
          </FormFull>
        </FormGrid>
        {erreurMdp ? <p className="mt-3 text-[13px] text-[var(--color-danger)]">{erreurMdp}</p> : null}
        <FormActions>
          {mdpChange ? (
            <span className="mr-auto inline-flex items-center gap-1.5 text-[13px] text-[var(--color-ok)]">
              <Check className="size-4" />
              Mot de passe changé.
            </span>
          ) : null}
          <Button variant="secondary" icon={changement ? Loader2 : KeyRound} disabled={!pretMdp || changement} onClick={() => void changer()}>
            {changement ? "Changement…" : "Changer le mot de passe"}
          </Button>
        </FormActions>
      </Section>

      <Section title="Session" description="Vous êtes connecté sur cet appareil. Se déconnecter n'efface rien : vos données restent dans l'espace de l'entreprise.">
        <Button variant="danger" icon={LogOut} onClick={() => void signOut()}>
          Se déconnecter
        </Button>
      </Section>
    </div>
  );
}

function Renseignement({ libelle, valeur, aide }: { libelle: string; valeur: string; aide?: string }) {
  return (
    <div className="space-y-1">
      <p className="text-[13px] font-medium text-ink">{libelle}</p>
      <p className="truncate rounded-lg border border-dashed border-line bg-surface-2/60 px-3 py-2 text-[13px] text-ink-muted" title={valeur}>
        {valeur}
      </p>
      {aide ? <p className="text-xs text-ink-faint">{aide}</p> : null}
    </div>
  );
}
