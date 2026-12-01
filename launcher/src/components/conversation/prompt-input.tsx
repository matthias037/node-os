"use client";

import * as React from "react";
import { useRef, useState, useEffect, useCallback, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { Sparkles, Code2, Zap, Globe } from "lucide-react";

// ----------------------------------------------------------------------
// Transition Physics
// ----------------------------------------------------------------------
const SPRING_TRANSITION =
  "max-width 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), height 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)";
const SMOOTH_HEIGHT_TRANSITION =
  "max-width 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), height 0.15s ease-out";

// ----------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------
export interface Attachment {
  id: string;
  file: File;
  /** URL d'objet de l'aperçu — vide pour un fichier qui n'est pas une image. */
  url: string;
  name: string;
  width?: number;
  height?: number;
}

// ----------------------------------------------------------------------
// Sub-components
// ----------------------------------------------------------------------
function MorphingText({ text }: { text: string }) {
  const [width, setWidth] = useState<number | "auto">("auto");
  const spanRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (spanRef.current) {
      setWidth(spanRef.current.offsetWidth);
    }
  }, [text]);

  return (
    <span
      className="relative inline-flex items-center justify-center overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]"
      style={{ width }}
    >
      <span ref={spanRef} className="invisible whitespace-nowrap px-1">
        {text}
      </span>
      <span
        key={text}
        className="absolute inset-0 flex items-center justify-center whitespace-nowrap animate-in fade-in zoom-in-95 duration-300"
      >
        {text}
      </span>
    </span>
  );
}

function ModelIcon({ model, className }: { model: string; className?: string }) {
  if (model.includes("Codestral")) {
    return <Code2 className={cn("size-3.5 text-ink-muted", className)} />;
  }
  if (model.includes("Small")) {
    return <Zap className={cn("size-3.5 text-ink-muted", className)} />;
  }
  return <Sparkles className={cn("size-3.5 text-accent", className)} />;
}

function ArrowUpIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M7 12V2M7 2L2.5 6.5M7 2L11.5 6.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="5" y="1" width="4" height="7" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M2.75 6.5V7a4.25 4.25 0 0 0 8.5 0v-.5M7 11.25V13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" fill="currentColor" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M7 2.5V11.5M2.5 7H11.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M2.5 2.5L11.5 11.5M11.5 2.5L2.5 11.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DynamicBarsIcon({ level }: { level: string }) {
  const isMediumOrHigh = level === "Medium" || level === "Max Effort";
  const isHigh = level === "Max Effort";

  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect
        x="1.5"
        y="8"
        width="2.5"
        height="4.5"
        rx="1"
        fill="currentColor"
        className="transition-opacity duration-300"
        opacity={1}
      />
      <rect
        x="5.75"
        y="5"
        width="2.5"
        height="7.5"
        rx="1"
        fill="currentColor"
        className="transition-opacity duration-300"
        opacity={isMediumOrHigh ? 1 : 0.3}
      />
      <rect
        x="10"
        y="2"
        width="2.5"
        height="10.5"
        rx="1"
        fill="currentColor"
        className="transition-opacity duration-300"
        opacity={isHigh ? 1 : 0.3}
      />
    </svg>
  );
}

// ----------------------------------------------------------------------
// Attachment Thumbnail
// ----------------------------------------------------------------------
/** « Devis.PDF » → « pdf ». */
function extensionDe(nom: string): string {
  const i = nom.lastIndexOf(".");
  return i <= 0 ? "" : nom.slice(i + 1).toLowerCase().slice(0, 5);
}

/**
 * Par fichier — le plafond du serveur (`lib/orchestrator/pieces-jointes.ts`).
 * Vérifié ici aussi : envoyer 30 Mo pour se les voir refuser ne sert personne.
 */
const TAILLE_MAX_PIECE = 4 * 1024 * 1024;

function AttachmentThumb({
  attachment,
  index,
  onRemove,
  onOpen,
  registerRef,
}: {
  attachment: Attachment;
  index: number;
  onRemove: (id: string) => void;
  onOpen: (attachment: Attachment, rect: DOMRect) => void;
  registerRef: (id: string, el: HTMLButtonElement | null) => void;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  return (
    <button
      ref={(el) => {
        btnRef.current = el;
        registerRef(attachment.id, el);
      }}
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={(e) => {
        e.stopPropagation();
        // Seule une image a un aperçu à agrandir.
        if (btnRef.current && attachment.url) {
          onOpen(attachment, btnRef.current.getBoundingClientRect());
        }
      }}
      style={{ animationDelay: `${index * 35}ms`, animationFillMode: "backwards" }}
      className={cn(
        "group relative size-12 shrink-0 overflow-hidden rounded-xl border border-line bg-surface-2 outline-none",
        "transition-transform duration-200 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:scale-[1.04] active:scale-[0.96]",
        "animate-in fade-in slide-in-from-top-3 zoom-in-90 duration-400",
      )}
      aria-label={attachment.url ? `Agrandir ${attachment.name}` : attachment.name}
      title={attachment.name}
    >
      {/* ⚠️  `<img>` et non `next/image`, à dessein : `attachment.url` est une
              URL d'objet créée dans le navigateur (`blob:`). Le serveur ne peut
              ni la récupérer ni en connaître les dimensions, donc l'optimiseur
              de Next n'a rien à optimiser — il échouerait. */}
      {attachment.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={attachment.url}
          alt={attachment.name}
          className="size-full object-cover"
          draggable={false}
        />
      ) : (
        // Un fichier sans aperçu : son extension, et le début de son nom.
        <span className="flex size-full flex-col items-center justify-center gap-0.5 px-1 text-center">
          <span className="text-[10px] font-bold uppercase text-ink-muted">
            {extensionDe(attachment.name) || "fichier"}
          </span>
          <span className="w-full truncate text-[8px] leading-tight text-ink-faint">{attachment.name}</span>
        </span>
      )}
      <span
        className={cn(
          "absolute inset-0 flex items-start justify-end bg-black/0 transition-colors duration-200",
          isHovered && "bg-black/40",
        )}
      >
        <span
          role="button"
          tabIndex={-1}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onRemove(attachment.id);
          }}
          className={cn(
            "m-1 flex size-4 items-center justify-center rounded-full bg-ink/90 text-[var(--color-surface)] shadow-sm transition-all duration-200 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:bg-ink hover:scale-110",
            isHovered ? "opacity-100 scale-100" : "opacity-0 scale-50 pointer-events-none",
          )}
          aria-label={`Retirer ${attachment.name}`}
        >
          <CloseIcon />
        </span>
      </span>
    </button>
  );
}

// ----------------------------------------------------------------------
// Shared-Element Gallery Modal
// ----------------------------------------------------------------------
function AttachmentGalleryModal({
  attachment,
  originRect,
  onClose,
}: {
  attachment: Attachment;
  originRect: DOMRect;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");
  const [targetRect, setTargetRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
    radius: number;
  } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const maxW = Math.min(window.innerWidth * 0.86, 560);
    const maxH = Math.min(window.innerHeight * 0.78, 720);

    const naturalW = attachment.width || 800;
    const naturalH = attachment.height || 600;
    const scale = Math.min(maxW / naturalW, maxH / naturalH, 1.6);

    const width = naturalW * scale;
    const height = naturalH * scale;

    const raf = requestAnimationFrame(() => {
      setTargetRect({
        top: (window.innerHeight - height) / 2,
        left: (window.innerWidth - width) / 2,
        width,
        height,
        radius: 20,
      });
      setPhase("open");
    });
    return () => cancelAnimationFrame(raf);
  }, [attachment]);

  const handleClose = useCallback(() => setPhase("closing"), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [handleClose]);

  const isOpen = phase === "open";
  const isClosing = phase === "closing";

  const geometry =
    isOpen && targetRect
      ? targetRect
      : {
          top: originRect.top,
          left: originRect.left,
          width: originRect.width,
          height: originRect.height,
          radius: 12,
        };

  const animEasing = isClosing ? "ease-out" : "cubic-bezier(0.175, 0.885, 0.32, 1.275)";
  const animDur = isClosing ? "0.3s" : "0.45s";
  const flipTransition = `top ${animDur} ${animEasing}, left ${animDur} ${animEasing}, width ${animDur} ${animEasing}, height ${animDur} ${animEasing}, border-radius ${animDur} ${animEasing}`;

  return (
    <div
      className="fixed inset-0 z-[100]"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-md transition-opacity duration-400"
        style={{ opacity: isOpen ? 1 : 0 }}
      />
      <div
        style={{
          position: "fixed",
          top: geometry.top,
          left: geometry.left,
          width: geometry.width,
          height: geometry.height,
          borderRadius: geometry.radius,
          transition: flipTransition,
          overflow: "hidden",
          boxShadow: isOpen
            ? "0 24px 60px -12px rgba(0, 0, 0, 0.6)"
            : "0 0px 0px 0px rgba(0, 0, 0, 0)",
        }}
        className="bg-ink border border-line-strong"
        onTransitionEnd={() => {
          if (phase === "closing") onClose();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          src={attachment.url}
          alt={attachment.name}
          className="size-full object-cover"
          draggable={false}
        />
      </div>

      <button
        type="button"
        onClick={handleClose}
        style={{ opacity: isOpen ? 1 : 0, transform: isOpen ? "scale(1)" : "scale(0.7)" }}
        className={cn(
          "fixed right-4 top-4 flex size-9 items-center justify-center rounded-full bg-ink/90 text-[var(--color-surface)] shadow-md backdrop-blur-sm",
          "transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)] hover:bg-ink hover:text-[var(--color-surface)]",
          !isOpen && "pointer-events-none",
        )}
      >
        <span className="scale-150">
          <CloseIcon />
        </span>
      </button>
    </div>
  );
}

// ----------------------------------------------------------------------
// Main Component
// ----------------------------------------------------------------------

export interface PromptInputProps {
  onSubmit?: (
    value: string,
    meta: { model: string; effort: string; attachments: File[]; enableWebSearch?: boolean },
  ) => void;
  placeholder?: string;
  className?: string;
  /**
   * Modèles proposés : `id` envoyé au serveur, `libelle` affiché.
   *
   * ⚠️  Ce sont deux choses DIFFÉRENTES, et les confondre a coûté cher : la
   *     liste ne portait que des libellés (« Mistral Large »), envoyés tels
   *     quels comme `modelId`. Aucun ne correspondait à un identifiant, la
   *     route retombait donc systématiquement sur le premier du catalogue —
   *     et tout était facturé au tarif du modèle le plus cher, quel que soit
   *     le choix du client.
   */
  models?: ReadonlyArray<{ id: string; libelle: string }>;
  efforts?: string[];
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  maxAttachments?: number;
}

export const PromptInput = React.forwardRef<HTMLDivElement, PromptInputProps>(
  (
    {
      onSubmit,
      placeholder = "Demander à NØDE IA...",
      className,
      models = [
        // « Automatique » en tête, et par défaut : une question courte part sur
        // le modèle rapide (1 crédit), une demande longue ou technique sur le
        // modèle de raisonnement (2 crédits). Le serveur résout AVANT de
        // débiter, donc le crédit prélevé est celui du modèle réellement
        // interrogé.
        { id: "auto", libelle: "Automatique" },
        // ⚠️  Des NIVEAUX, plus des noms de modèles du fournisseur. « Mistral
        //     Large » était proposé ici alors que la clé le refuse en 403 : le
        //     client choisissait une chose et en obtenait une autre.
        { id: "approfondi", libelle: "Approfondi" },
        { id: "mistral-small-latest", libelle: "Rapide" },
        { id: "codestral-latest", libelle: "Codestral" },
      ],
      efforts = ["Low", "Medium", "Max Effort"],
      defaultValue = "",
      value: controlledValue,
      onChange,
      maxAttachments = 4,
    },
    ref,
  ) => {
    const [expanded, setExpanded] = useState(false);
    const [isSmoothResize, setIsSmoothResize] = useState(false);
    const [localValue, setLocalValue] = useState(defaultValue);
    const [selectedModel, setSelectedModel] = useState(models[0]);
    const [effortIndex, setEffortIndex] = useState(1);
    const [isWebSearchActive, setIsWebSearchActive] = useState(false);
    const [isModelSelectOpen, setIsModelSelectOpen] = useState(false);

    const [attachments, setAttachments] = useState<Attachment[]>([]);
    /** Ce qui n'a pas pu être joint, dit sous la saisie. */
    const [avisPieces, setAvisPieces] = useState<string | null>(null);
    const [activeAttachment, setActiveAttachment] = useState<{
      attachment: Attachment;
      rect: DOMRect;
    } | null>(null);

    // Audio/Voice recording states
    const [isRecording, setIsRecording] = useState(false);
    /**
     * Le navigateur sait-il transcrire la parole ?
     *
     * ⚠️  `SpeechRecognition` n'existe que sur Chrome et Edge. Sur Firefox et
     *     Safari — donc sur une bonne part des Mac et des iPhone — il est
     *     absent, et c'est le cas que le code d'origine traitait en ÉCRIVANT
     *     UNE FAUSSE PHRASE dans la zone de saisie.
     *
     * ⚠️  `useSyncExternalStore` PLUTÔT QU'UN EFFET, et ce n'est pas un détail
     *     de style : `window` n'existe pas au rendu serveur, et le lire dans un
     *     effet pour poser un état déclenche un rendu en cascade que le lint
     *     signale à juste titre. Ce crochet est fait pour lire une valeur
     *     extérieure à React, avec un instantané SERVEUR distinct.
     *
     *     L'instantané serveur vaut `true` : le cas majoritaire est Chrome, et
     *     mieux vaut un bouton actif rendu inerte pendant une image qu'un
     *     bouton grisé qui s'allume.
     */
    const dicteePossible = useSyncExternalStore(
      // La capacité ne change jamais en cours de vie : aucun abonnement.
      () => () => {},
      () =>
        Boolean(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition,
        ),
      () => true,
    );
    const [audioData, setAudioData] = useState<number[]>(new Array(5).fill(0));
    const valueRef = useRef(controlledValue !== undefined ? controlledValue : localValue);

    // Refs for Web Audio & Speech Recognition cleanup
    const streamRef = useRef<MediaStream | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const rafRef = useRef<number | null>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognitionRef = useRef<any>(null);

    const [hoverStyle, setHoverStyle] = useState({
      opacity: 0,
      transform: "translateY(0px) scale(0.95)",
      transition: "none",
    });
    const [containerHeight, setContainerHeight] = useState(116);
    const [textareaHeight, setTextareaHeight] = useState(68);
    const [isScrolling, setIsScrolling] = useState(false);

    const isControlled = controlledValue !== undefined;
    const value = isControlled ? controlledValue : localValue;
    const hasValue = value.trim() !== "" || attachments.length > 0;
    const hasAttachments = attachments.length > 0;

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const internalContainerRef = useRef<HTMLDivElement>(null);
    const topFadeRef = useRef<HTMLDivElement>(null);
    const bottomFadeRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const thumbRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

    // Sync value ref for audio callback closure
    useEffect(() => {
      valueRef.current = value;
    }, [value]);

    const updateFades = () => {
      const el = textareaRef.current;
      if (!el) return;
      const { scrollTop, scrollHeight, clientHeight } = el;
      if (topFadeRef.current) {
        topFadeRef.current.style.opacity = Math.min(scrollTop / 20, 1).toString();
      }
      if (bottomFadeRef.current) {
        const bottomScroll = scrollHeight - clientHeight - scrollTop;
        bottomFadeRef.current.style.opacity = Math.min(
          Math.max(bottomScroll - 16, 0) / 10,
          1,
        ).toString();
      }
    };

    const handleValueChange = useCallback(
      (val: string) => {
        setIsSmoothResize(true);
        if (!isControlled) setLocalValue(val);
        onChange?.(val);
      },
      [isControlled, onChange],
    );

    // --- Voice Recording Logic ---
    const stopRecording = useCallback(() => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
      setIsRecording(false);
      setAudioData(new Array(5).fill(0));
    }, []);

    const startRecording = useCallback(async () => {
      // ── ⚠️  LE DÉFAUT QUE CE CONTRÔLE REMPLACE ────────────────────────────
      //
      //     Sans `SpeechRecognition`, le code écrivait mot à mot, dans la zone
      //     de saisie, une phrase CODÉE EN DUR — « Peux-tu analyser les
      //     opportunités dans Frappe CRM et générer un devis sur mesure ? » —
      //     pendant que l'onde sonore s'animait et que le micro était bien
      //     ouvert. La personne parlait, lisait autre chose apparaître, et
      //     pouvait l'envoyer sans s'en apercevoir : une question qu'elle
      //     n'avait pas posée, facturée en crédits.
      //
      //     C'est la même faute que les données d'exemple retirées de cet écran
      //     le 01/09/2026, en pire : là on fabriquait une donnée, ici on
      //     fabriquait les MOTS DE L'UTILISATEUR.
      //
      // ⚠️  Ne jamais remplacer ce refus par une simulation, même « pour la
      //     démonstration ». Un micro qui n'écoute pas doit le dire.
      const Reconnaissance =
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      //     Garde conservée bien que le bouton soit désactivé : au premier
      //     rendu, l'instantané serveur vaut `true` et le bouton répond encore.
      if (!Reconnaissance) return;

      setIsSmoothResize(false);
      setExpanded(true);

      let stream: MediaStream | null = null;
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
      } catch {
        console.warn("Microphone non disponible ou refusé.");
      }

      setIsRecording(true);

      if (stream) {
        streamRef.current = stream;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateVisualizer = () => {
          analyser.getByteFrequencyData(dataArray);
          const bands = new Array(5).fill(0);
          const step = Math.floor(dataArray.length / 5);
          for (let i = 0; i < 5; i++) {
            let sum = 0;
            for (let j = 0; j < step; j++) {
              sum += dataArray[i * step + j];
            }
            bands[i] = sum / step / 255;
          }
          setAudioData(bands);
          rafRef.current = requestAnimationFrame(updateVisualizer);
        };
        updateVisualizer();

        {
          const recognition = new Reconnaissance();
          recognition.continuous = true;
          recognition.interimResults = true;

          let baseline = valueRef.current;

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          recognition.onresult = (event: any) => {
            let interimTranscript = "";
            let finalTranscript = "";

            for (let i = event.resultIndex; i < event.results.length; ++i) {
              if (event.results[i].isFinal) {
                finalTranscript += event.results[i][0].transcript;
              } else {
                interimTranscript += event.results[i][0].transcript;
              }
            }

            if (finalTranscript) {
              baseline += (baseline ? " " : "") + finalTranscript;
            }

            handleValueChange((baseline + (interimTranscript ? " " + interimTranscript : "")).trim());
          };

          recognition.onerror = () => {
            stopRecording();
          };

          recognition.onend = () => {
            stopRecording();
          };

          recognitionRef.current = recognition;
          recognition.start();
        }
      } else {
        // Micro refusé ou indisponible : on transcrit quand même, la
        // reconnaissance du navigateur ouvre son propre flux. Seule l'onde
        // sonore manque, faute de signal à mesurer.
        const recognition = new Reconnaissance();
        recognition.continuous = true;
        recognition.interimResults = true;
        let baseline = valueRef.current;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onresult = (event: any) => {
          let interim = "";
          let final = "";
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) final += event.results[i][0].transcript;
            else interim += event.results[i][0].transcript;
          }
          if (final) baseline += (baseline ? " " : "") + final;
          handleValueChange((baseline + (interim ? " " + interim : "")).trim());
        };
        recognition.onerror = () => stopRecording();
        recognition.onend = () => stopRecording();
        recognitionRef.current = recognition;
        recognition.start();
      }
    }, [handleValueChange, stopRecording]);

    useEffect(() => {
      if (isRecording && textareaRef.current) {
        textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
      }
    }, [value, isRecording]);

    useEffect(() => {
      return () => {
        stopRecording();
        attachments.forEach((a) => URL.revokeObjectURL(a.url));
      };
    }, [stopRecording, attachments]);

    useEffect(() => {
      if ((value.trim() !== "" || hasAttachments) && !expanded) {
        requestAnimationFrame(() => {
          setIsSmoothResize(false);
          setExpanded(true);
        });
      }
    }, [value, expanded, hasAttachments]);

    useEffect(() => {
      if (expanded && !isRecording) {
        const timer = setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.focus();
            const length = textareaRef.current.value.length;
            textareaRef.current.setSelectionRange(length, length);
          }
        }, 50);
        return () => clearTimeout(timer);
      }
    }, [expanded, isRecording]);

    useEffect(() => {
      if (!textareaRef.current) return;
      const el = textareaRef.current;

      const currentHeight = el.style.height;
      el.style.transition = "none";
      el.style.height = "0px";
      const scrollHeight = el.scrollHeight;
      el.style.height = currentHeight;
      void el.offsetHeight;
      el.style.transition = "";

      const newHeight = Math.max(68, Math.min(scrollHeight, 160));
      el.style.height = `${newHeight}px`;

      setTextareaHeight(newHeight);
      setIsScrolling(scrollHeight > 160);

      setTimeout(updateFades, 0);
    }, [value, expanded]);

    useEffect(() => {
      requestAnimationFrame(() => {
        setContainerHeight(Math.max(116, textareaHeight + 48));
        updateFades();
      });
    }, [textareaHeight]);

    useEffect(() => {
      if (!isModelSelectOpen) return;
      const handleOutsideClick = (e: MouseEvent) => {
        if (
          internalContainerRef.current &&
          !internalContainerRef.current.contains(e.target as Node)
        ) {
          setIsModelSelectOpen(false);
        }
      };
      document.addEventListener("mousedown", handleOutsideClick);
      return () => document.removeEventListener("mousedown", handleOutsideClick);
    }, [isModelSelectOpen]);

    const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
      if (
        internalContainerRef.current &&
        internalContainerRef.current.contains(e.relatedTarget as Node)
      )
        return;
      if (value.trim() === "" && !hasAttachments && !isRecording) {
        setIsSmoothResize(false);
        setExpanded(false);
        setIsModelSelectOpen(false);
      }
    };

    const handleSubmit = () => {
      if (value.trim() === "" && !hasAttachments) return;
      setIsSmoothResize(false);
      onSubmit?.(value, {
        model: selectedModel.id,
        effort: efforts[effortIndex],
        attachments: attachments.map((a) => a.file),
        enableWebSearch: isWebSearchActive,
      });
      handleValueChange("");
      attachments.forEach((a) => URL.revokeObjectURL(a.url));
      setAttachments([]);
      setAvisPieces(null);
      setExpanded(false);
      setIsModelSelectOpen(false);
    };

    const cycleEffort = (e: React.MouseEvent) => {
      e.stopPropagation();
      setEffortIndex((prev) => (prev + 1) % efforts.length);
    };

    const openFileChooser = (e: React.MouseEvent) => {
      e.stopPropagation();
      fileInputRef.current?.click();
    };

    const handleFilesChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const choisis = Array.from(e.target.files ?? []);
      e.target.value = "";

      // Tout format est accepté ici : c'est le serveur qui sait lire, et qui
      // dit ce qu'il ne lit pas. Seule la taille se juge dès maintenant.
      const tropGros = choisis.filter((f) => f.size > TAILLE_MAX_PIECE);
      const files = choisis.filter((f) => f.size <= TAILLE_MAX_PIECE);
      const room = Math.max(0, maxAttachments - attachments.length);
      const accepted = files.slice(0, room);
      const avis = [
        tropGros.length > 0
          ? `${tropGros.map((f) => `« ${f.name} »`).join(", ")} dépasse${tropGros.length > 1 ? "nt" : ""} 4 Mo.`
          : "",
        files.length > room ? `${maxAttachments} fichiers au plus par question.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      setAvisPieces(avis || null);

      if (accepted.length === 0) return;

      if (!expanded) {
        setIsSmoothResize(false);
        setExpanded(true);
      } else {
        setIsSmoothResize(true);
      }

      for (const file of accepted) {
        if (!file.type.startsWith("image/")) {
          addAttachment(file, "", 0, 0);
          continue;
        }
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => addAttachment(file, url, img.naturalWidth, img.naturalHeight);
        img.onerror = () => addAttachment(file, url, 800, 600);
        img.src = url;
      }
    };

    const addAttachment = (file: File, url: string, width: number, height: number) => {
      const id = `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;
      setAttachments((prev) => [...prev, { id, file, url, name: file.name, width, height }]);
    };

    const removeAttachment = (id: string) => {
      setIsSmoothResize(true);
      setAttachments((prev) => {
        const target = prev.find((a) => a.id === id);
        if (target) URL.revokeObjectURL(target.url);
        return prev.filter((a) => a.id !== id);
      });
      thumbRefs.current.delete(id);
    };

    const showArrow = hasValue && !isRecording;
    const showStop = isRecording;
    const showMic = !hasValue && !isRecording;

    const onActionButtonClick = (e: React.MouseEvent) => {
      e.preventDefault();
      if (isRecording) {
        stopRecording();
      } else if (hasValue) {
        handleSubmit();
      } else {
        startRecording();
      }
    };

    return (
      <>
        <div
          ref={(node) => {
            if (typeof ref === "function") ref(node);
            else if (ref) ref.current = node;
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            internalContainerRef.current = node;
          }}
          onBlur={handleBlur}
          className={cn("relative flex flex-col w-full mx-auto", className)}
          style={{
            maxWidth: expanded ? 640 : 540,
            transition: isSmoothResize
              ? "max-width 0.15s ease-out"
              : "max-width 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFilesChosen}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
          />

          {/* Attachment bar */}
          <div
            aria-hidden={!hasAttachments}
            style={{
              height: hasAttachments && expanded ? 68 : 0,
              transition: isSmoothResize
                ? "height 0.15s ease-out"
                : "height 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
            }}
            className="w-full relative z-0 overflow-hidden"
          >
            <div
              style={{
                position: "absolute",
                bottom: -8,
                left: 20,
                right: 20,
                height: 68,
                transform: hasAttachments && expanded ? "translateY(0)" : "translateY(100%)",
                opacity: hasAttachments && expanded ? 1 : 0,
                transition: isSmoothResize
                  ? "transform 0.15s ease-out, opacity 0.15s ease-out"
                  : "transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease-out",
              }}
              className="border border-line border-b-0 bg-surface-2 rounded-t-2xl px-2 pt-2 pb-1 flex items-start gap-2 overflow-x-auto prompt-scrollbar"
            >
              {attachments.map((attachment, index) => (
                <AttachmentThumb
                  key={attachment.id}
                  attachment={attachment}
                  index={index}
                  onRemove={removeAttachment}
                  onOpen={(a, rect) => setActiveAttachment({ attachment: a, rect })}
                  registerRef={(id, el) => thumbRefs.current.set(id, el)}
                />
              ))}
            </div>
          </div>

          {/* Input Card Container */}
          <div
            style={{
              borderRadius: 28,
              height: expanded ? containerHeight : 54,
              outline: "none",
              boxShadow: "0 4px 12px rgba(0,0,0,0.05)",
              transition: isSmoothResize ? SMOOTH_HEIGHT_TRANSITION : SPRING_TRANSITION,
              overflow: expanded ? "visible" : "hidden",
            }}
            className={cn(
              "relative w-full border border-line bg-surface-2 z-10 transition-colors",
              // ⚠️  Le champ lui-même porte `no-ring` et `outline:none`, et
              //     l'anneau global exclut déjà textarea : il n'y avait donc
              //     AUCUN indicateur de focus. Invisible à la souris,
              //     bloquant au clavier — on ne savait pas où l'on écrivait.
              //     Recette reprise d'`inputClasses` (erp/field.tsx), pour ne
              //     pas inventer un second langage de focus.
              "focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20",
            )}
          >
            <textarea
              ref={textareaRef}
              value={value}
              onFocus={() => {
                if (!expanded) {
                  setIsSmoothResize(false);
                  setExpanded(true);
                }
              }}
              onChange={(e) => handleValueChange(e.target.value)}
              onScroll={updateFades}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
                if (e.key === "Escape" && value.trim() === "" && !hasAttachments) {
                  setIsSmoothResize(false);
                  setExpanded(false);
                  setIsModelSelectOpen(false);
                }
              }}
              placeholder={placeholder}
              aria-label="Prompt"
              disabled={isRecording}
              style={{
                outline: "none",
                boxShadow: "none",
                border: "none",
                transition: isSmoothResize
                  ? "height 0.15s ease-out"
                  : "height 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
              }}
              className={cn(
                "no-ring prompt-scrollbar absolute top-0 inset-x-0 z-[1] w-full resize-none bg-transparent pl-4 pr-12 py-3.5 text-sm leading-[22px] text-ink outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 border-none ring-0 placeholder:font-normal placeholder:text-ink-muted cursor-text",
                isScrolling ? "overflow-y-auto" : "overflow-y-hidden",
                isRecording && "pointer-events-none",
              )}
            />

            {/* Bottom Actions Row */}
            <div
              className={cn(
                "absolute bottom-2 left-3 right-12 z-[10] flex items-center gap-1 transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                expanded && !isRecording
                  ? "opacity-100 blur-0 translate-y-0 pointer-events-auto"
                  : "opacity-0 blur-sm translate-y-2 pointer-events-none",
              )}
            >
              <div className="relative">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsModelSelectOpen((prev) => !prev);
                  }}
                  className={cn(
                    "group flex items-center gap-1.5 rounded-full px-2.5 py-1 text-ink transition-all duration-200 outline-none hover:bg-surface-2 hover:text-ink cursor-pointer border border-line bg-surface shadow-xs",
                    isModelSelectOpen ? "bg-surface-2 text-ink border-line-strong" : "",
                  )}
                  aria-label={`Modèle : ${selectedModel.libelle}`}
                >
                  <ModelIcon
                    model={selectedModel.libelle}
                    className="size-3.5 opacity-90 group-hover:opacity-100 transition-opacity"
                  />
                  <span className="text-xs font-semibold select-none transition-colors">
                    <MorphingText text={selectedModel.libelle} />
                  </span>
                </button>

                {/* Model dropdown */}
                <div
                  style={{ transformOrigin: "bottom left" }}
                  className={cn(
                    "absolute bottom-full left-0 mb-2.5 z-50 w-48 rounded-2xl border border-line bg-surface p-1.5 shadow-xl backdrop-blur-xl flex flex-col gap-1 transition-all duration-400 cursor-default text-ink",
                    isModelSelectOpen
                      ? "opacity-100 scale-100 translate-y-0 pointer-events-auto ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                      : "opacity-0 scale-95 translate-y-3 pointer-events-none ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                  )}
                >
                  <div className="relative flex flex-col gap-0.5">
                    <div
                      style={hoverStyle}
                      className="absolute left-0 right-0 top-0 h-8 -z-10 rounded-xl bg-surface-2 border border-line pointer-events-none"
                    />
                    {models.map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => {
                          setHoverStyle({
                            opacity: 1,
                            transform: `translateY(${idx * 34}px) scale(1)`,
                            transition:
                              hoverStyle.opacity === 0
                                ? "opacity 0.15s ease-out"
                                : "transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.15s ease",
                          });
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedModel(m);
                          setIsModelSelectOpen(false);
                        }}
                        className="group relative flex h-8 w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-ink outline-none active:scale-[0.98] cursor-pointer hover:text-ink"
                      >
                        <span className="flex items-center gap-2">
                          <ModelIcon model={m.libelle} className="size-3.5 opacity-90 text-accent" />
                          {m.libelle}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={cycleEffort}
                className="group flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-ink transition-all duration-200 hover:bg-surface-2 hover:text-ink outline-none cursor-pointer shadow-xs"
              >
                <DynamicBarsIcon level={efforts[effortIndex]} />
                <span className="text-xs font-semibold select-none transition-colors">
                  <MorphingText text={efforts[effortIndex]} />
                </span>
              </button>

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsWebSearchActive((prev) => !prev);
                }}
                className={cn(
                  "group flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold shadow-xs transition-all duration-200 outline-none cursor-pointer border select-none",
                  isWebSearchActive
                    ? "border-[var(--color-ok)]/50 bg-[var(--color-ok)]/10 text-[var(--color-ok)] font-bold"
                    : "border-line bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink",
                )}
                title={isWebSearchActive ? "Recherche Web activée" : "Activer la Recherche Web"}
              >
                <Globe className={cn("size-3.5 transition-transform", isWebSearchActive ? "text-[var(--color-ok)] scale-110 animate-pulse" : "text-ink-faint")} />
                <span>Web</span>
              </button>

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={openFileChooser}
                disabled={attachments.length >= maxAttachments}
                aria-label="Joindre des fichiers"
                title={`Joindre des fichiers — ${maxAttachments} au plus, 4 Mo chacun`}
                className="ml-auto flex size-7 items-center justify-center rounded-full text-ink-muted transition-all duration-200 hover:bg-surface-hover/80 hover:text-ink outline-none cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <PlusIcon />
              </button>
            </div>

            {/* Audio Wave Visualizer */}
            <div
              className={cn(
                "absolute right-12 bottom-2 z-[10] flex h-8 items-center justify-end gap-[3px] transition-all duration-400 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                isRecording
                  ? "w-16 opacity-100 translate-x-0"
                  : "w-0 opacity-0 translate-x-4 pointer-events-none",
              )}
            >
              {audioData.map((val, i) => (
                <div
                  key={i}
                  className="w-1 rounded-full bg-accent transition-[height] duration-75 ease-out"
                  style={{ height: `${Math.max(4, val * 24)}px` }}
                />
              ))}
            </div>

            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={onActionButtonClick}
              // ⚠️  Désactivé — et non « actif mais sans effet » — quand le
              //     navigateur ne sait pas transcrire. Un micro cliquable qui
              //     n'écoute pas est ce qui rendait la fausse dictée crédible.
              disabled={showMic && !dicteePossible}
              aria-label={
                showArrow
                  ? "Envoyer"
                  : showStop
                    ? "Arrêter la dictée"
                    : dicteePossible
                      ? "Dicter"
                      : "Dictée indisponible sur ce navigateur"
              }
              title={
                showMic && !dicteePossible
                  ? "La dictée du navigateur fonctionne sur Chrome et Edge. Sur Mac et iPhone, utilisez la dictée du clavier."
                  : undefined
              }
              style={{ borderRadius: 9999 }}
              className={cn(
                "absolute right-2.5 bottom-2.5 z-[10] flex h-8 w-8 items-center justify-center bg-accent text-accent-ink shadow-md transition-all duration-300 outline-none",
                showMic && !dicteePossible
                  ? "opacity-40 cursor-not-allowed"
                  : "hover:bg-accent-hover cursor-pointer",
              )}
            >
              <span className="relative flex h-full w-full items-center justify-center">
                <span
                  className={cn(
                    "absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                    showArrow
                      ? "opacity-100 scale-100 rotate-0 blur-none"
                      : "opacity-0 scale-50 rotate-45 blur-[1px] pointer-events-none",
                  )}
                >
                  <ArrowUpIcon />
                </span>
                <span
                  className={cn(
                    "absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                    showMic
                      ? "opacity-100 scale-100 rotate-0 blur-none"
                      : "opacity-0 scale-50 -rotate-45 blur-[1px] pointer-events-none",
                  )}
                >
                  <MicIcon />
                </span>
                <span
                  className={cn(
                    "absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.175,0.885,0.32,1.275)]",
                    showStop
                      ? "opacity-100 scale-100 rotate-0 blur-none"
                      : "opacity-0 scale-50 rotate-45 blur-[1px] pointer-events-none",
                  )}
                >
                  <StopIcon />
                </span>
              </span>
            </button>
          </div>

          {avisPieces && (
            <p role="status" className="mt-2 px-4 text-xs text-[var(--color-danger)]">
              {avisPieces}
            </p>
          )}
        </div>

        {activeAttachment && (
          <AttachmentGalleryModal
            attachment={activeAttachment.attachment}
            originRect={activeAttachment.rect}
            onClose={() => setActiveAttachment(null)}
          />
        )}
      </>
    );
  },
);

PromptInput.displayName = "PromptInput";
