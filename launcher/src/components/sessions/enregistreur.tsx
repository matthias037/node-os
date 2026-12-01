"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Square, Upload, Loader2 } from "lucide-react";
import { captureAudioDisponible } from "@/lib/navigateur";

/**
 * Capture audio dans le navigateur.
 *
 * ── Pourquoi `MediaRecorder` et rien d'autre ────────────────────────────────
 *
 * Il est natif depuis des années dans tous les navigateurs que nos clients
 * utilisent, il encode en Opus/WebM sans dépendance, et il rend directement un
 * `Blob` qu'on envoie tel quel. Une bibliothèque tierce aurait ajouté des
 * centaines de kilo-octets pour convertir en WAV — un format cinq fois plus
 * lourd à téléverser, sans gain de qualité pour de la parole.
 *
 * ── Le format retenu, et le repli ───────────────────────────────────────────
 *
 * `audio/webm;codecs=opus` d'abord. Safari ne le connaît pas et rend du MP4 :
 * on interroge donc `isTypeSupported` plutôt que d'imposer un format, sans quoi
 * l'enregistrement échouerait silencieusement sur iPhone et Mac.
 *
 * ── Les pistes sont coupées, explicitement ──────────────────────────────────
 *
 * Sans `track.stop()`, la pastille d'enregistrement reste allumée dans l'onglet
 * après l'arrêt. Le micro n'écoute plus rien, mais l'utilisateur croit le
 * contraire — et il a raison de s'en inquiéter.
 */

const FORMATS = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

function formatSupporte(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return FORMATS.find((f) => MediaRecorder.isTypeSupported(f)) ?? null;
}

export function dureeLisible(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const deuxChiffres = (n: number) => String(n).padStart(2, "0");
  return h > 0
    ? `${h}:${deuxChiffres(m)}:${deuxChiffres(s)}`
    : `${deuxChiffres(m)}:${deuxChiffres(s)}`;
}

interface Props {
  onCapture: (blob: Blob, mime: string) => void;
  desactive?: boolean;
}

export function Enregistreur({ onCapture, desactive = false }: Props) {
  const [etat, setEtat] = useState<"pret" | "enregistrement" | "demande">("pret");
  const [ecoule, setEcoule] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const [niveau, setNiveau] = useState(0);

  // `onCapture` change à chaque frappe du parent. `onstop` étant posé une
  // seule fois, il doit lire la version COURANTE, pas celle du démarrage.
  const onCaptureRef = useRef(onCapture);
  useEffect(() => {
    onCaptureRef.current = onCapture;
  });

  const recorder = useRef<MediaRecorder | null>(null);
  const morceaux = useRef<Blob[]>([]);
  const flux = useRef<MediaStream | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const rafId = useRef<number | null>(null);
  const debut = useRef(0);

  /** Coupe tout : pistes, contexte audio, boucle d'animation. */
  const relacher = useCallback(() => {
    if (rafId.current !== null) cancelAnimationFrame(rafId.current);
    rafId.current = null;
    flux.current?.getTracks().forEach((t) => t.stop());
    flux.current = null;
    void audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
  }, []);

  // Un composant démonté pendant un enregistrement laisserait le micro ouvert.
  useEffect(() => relacher, [relacher]);

  useEffect(() => {
    if (etat !== "enregistrement") return;
    const t = setInterval(() => setEcoule(Date.now() - debut.current), 200);
    return () => clearInterval(t);
  }, [etat]);

  const demarrer = useCallback(async () => {
    setErreur(null);

    // Deux causes distinctes se manifestent par le même `undefined`, et elles
    // n'appellent pas le même conseil : sur une origine HTTP, le navigateur
    // n'est pas en cause et changer de navigateur ne servirait à rien.
    const dispo = captureAudioDisponible();
    if (!dispo.possible) {
      setErreur(
        dispo.raison === "contexte"
          ? "L'enregistrement exige une connexion sécurisée (https). Vous êtes " +
            "sur une adresse non sécurisée : ouvrez l'application par son " +
            "adresse habituelle, ou importez un fichier audio."
          : "Votre navigateur ne permet pas l'enregistrement audio. Importez " +
            "plutôt un fichier.",
      );
      return;
    }

    const mime = formatSupporte();
    if (!mime) {
      setErreur(
        "Votre navigateur ne gère aucun format d'enregistrement compatible. " +
          "Importez plutôt un fichier audio.",
      );
      return;
    }

    setEtat("demande");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          // La parole en réunion vient de plusieurs directions et de loin : la
          // suppression de bruit et le contrôle de gain font plus pour la
          // transcription qu'un débit élevé.
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      setEtat("pret");
      const nom = (err as DOMException)?.name;
      setErreur(
        nom === "NotAllowedError"
          ? "Accès au micro refusé. Autorisez-le dans votre navigateur, puis réessayez."
          : nom === "NotFoundError"
            ? "Aucun micro détecté sur cet appareil."
            : "Micro inaccessible.",
      );
      return;
    }

    flux.current = media;
    morceaux.current = [];

    // Indicateur de niveau : sans lui, on ne sait pas si le micro capte quelque
    // chose avant d'avoir perdu une heure de réunion.
    try {
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const source = ctx.createMediaStreamSource(media);
      const analyseur = ctx.createAnalyser();
      analyseur.fftSize = 512;
      source.connect(analyseur);
      const donnees = new Uint8Array(analyseur.frequencyBinCount);
      const boucle = () => {
        analyseur.getByteTimeDomainData(donnees);
        let max = 0;
        for (const v of donnees) max = Math.max(max, Math.abs(v - 128));
        setNiveau(Math.min(1, max / 96));
        rafId.current = requestAnimationFrame(boucle);
      };
      boucle();
    } catch {
      // L'indicateur est un confort : son échec ne doit pas empêcher
      // d'enregistrer.
    }

    const mr = new MediaRecorder(media, { mimeType: mime });
    mr.ondataavailable = (e) => {
      if (e.data.size > 0) morceaux.current.push(e.data);
    };
    mr.onstop = () => {
      const blob = new Blob(morceaux.current, { type: mime.split(";")[0] });
      relacher();
      setNiveau(0);
      setEtat("pret");
      setEcoule(0);
      // ⚠️  PAR LA RÉF, jamais par la fermeture. `onstop` est posé UNE FOIS,
      //     au démarrage : il capture le `onCapture` de ce rendu-là. Or
      //     `onCapture` est recréé à chaque frappe dans le champ titre — le
      //     titre saisi PENDANT l'enregistrement était donc silencieusement
      //     perdu, et la session prenait son nom daté.
      //
      //     Le défaut n'était pas atteignable tant que le champ titre était
      //     au-dessus du bouton. Il l'est devenu en le descendant dessous,
      //     ce qui invite justement à le remplir pendant qu'on enregistre.
      onCaptureRef.current(blob, mime.split(";")[0]);
    };
    // Un morceau par seconde : en cas de plantage de l'onglet, on ne perd que
    // la dernière seconde plutôt que toute la réunion.
    mr.start(1000);
    recorder.current = mr;
    debut.current = Date.now();
    setEtat("enregistrement");
  }, [relacher]);

  const arreter = useCallback(() => {
    recorder.current?.stop();
    recorder.current = null;
  }, []);

  const importer = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      if (!f) return;
      onCaptureRef.current(f, (f.type || "audio/mpeg").split(";")[0]);
      // Réinitialisé pour qu'un second import du MÊME fichier déclenche bien
      // l'événement : sans cela, `change` ne se produit pas.
      e.target.value = "";
    },
    [],
  );

  return (
    <div className="space-y-4">
      {erreur ? (
        <p className="rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
          {erreur}
        </p>
      ) : null}

      <div className="flex flex-col items-center gap-4 rounded-2xl border border-line bg-surface-2 px-6 py-8">
        {etat === "enregistrement" ? (
          <>
            <div className="relative grid size-20 place-items-center">
              {/* Halo proportionnel au niveau capté : une pastille fixe ne dit
                  pas si le micro entend quoi que ce soit. */}
              <span
                className="absolute rounded-full bg-danger/20 transition-transform duration-100"
                style={{
                  width: "5rem",
                  height: "5rem",
                  transform: `scale(${1 + niveau * 0.5})`,
                }}
              />
              <span className="relative grid size-14 place-items-center rounded-full bg-danger text-white">
                <Mic className="size-6" />
              </span>
            </div>
            <p className="text-2xl font-semibold tabular-nums text-ink">
              {dureeLisible(ecoule)}
            </p>
            <button
              type="button"
              onClick={arreter}
              className="inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-medium text-surface transition-opacity hover:opacity-90"
            >
              <Square className="size-4" />
              Arrêter l&apos;enregistrement
            </button>
          </>
        ) : (
          <>
            <span className="grid size-16 place-items-center rounded-full bg-surface text-ink-faint">
              <Mic className="size-7" />
            </span>
            <p className="text-center text-sm text-ink-muted">
              Lancez l&apos;enregistrement, ou importez un fichier audio existant.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void demarrer()}
                disabled={desactive || etat === "demande"}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-accent-strong disabled:opacity-60"
              >
                {etat === "demande" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Mic className="size-4" />
                )}
                Enregistrer
              </button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface-hover">
                <Upload className="size-4" />
                Importer un fichier
                <input
                  type="file"
                  accept="audio/*"
                  onChange={importer}
                  disabled={desactive}
                  className="hidden"
                />
              </label>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
