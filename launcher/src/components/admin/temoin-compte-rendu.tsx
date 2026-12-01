"use client";

import { Suspense, useEffect, useState } from "react";

import { FicheSession } from "@/components/sessions/fiche-session";
import type { SessionIa } from "@/lib/sessions/depot";

/**
 * Le compte-rendu d'une réunion, sur la planche de charte.
 *
 * ── Pourquoi un témoin ──────────────────────────────────────────────────────
 *
 * La fiche d'une séance ne se juge que devant un compte-rendu, et un
 * compte-rendu demande une base, un enregistrement et une analyse payée. Celui-ci
 * est inventé : il montre d'un coup tout ce que l'écran sait dire — les suites à
 * donner de chaque nature, un sujet et sa synthèse, une citation retrouvée et
 * une qui ne l'a pas été, un montant à vérifier, un intervenant nommé et un qui
 * ne l'est pas.
 *
 * ⚠️  RIEN N'EST LU NI ÉCRIT. La séance n'existe pas : « Relancer l'analyse » et
 *     « Enregistrer les noms » échouent ici, et c'est sans conséquence. Les
 *     boutons « Ouvrir… » mènent aux vrais écrans, que la planche — ouverte sans
 *     session — renvoie à la connexion.
 */

const SEANCE: SessionIa = {
  id: "00000000-0000-4000-8000-00000000c0de",
  titre: "Point d'atelier du lundi",
  type: "reunion",
  statut: "terminee",
  audioMime: "audio/wav",
  audioOctets: 1_760_000,
  dureeMs: 220_000,
  langue: "fr",
  transcription: "",
  segments: [
    { debutMs: 14_000, finMs: 22_000, locuteur: "speaker_2", texte: "La Scierie du Bessin annonce trois semaines de délai sur le chêne." },
    { debutMs: 31_000, finMs: 39_000, locuteur: "speaker_2", texte: "Le devis de la scierie est à 4 800 euros pour les deux lots." },
    { debutMs: 40_000, finMs: 48_000, locuteur: "speaker_1", texte: "D'accord, c'est acté, on commande les deux lots de chêne cette semaine." },
    { debutMs: 95_000, finMs: 102_000, locuteur: "speaker_3", texte: "Je prépare le devis pour la boulangerie Martin avant jeudi." },
    { debutMs: 160_000, finMs: 172_000, locuteur: "speaker_1", texte: "De mon côté j'écris à l'hôtel pour confirmer la date du 20 octobre." },
  ],
  locuteurs: [
    { id: "speaker_1", nom: "Marie", tempsMs: 150_000 },
    { id: "speaker_2", nom: "Karim", tempsMs: 120_000 },
    { id: "speaker_3", tempsMs: 90_000 },
  ],
  rapport: {
    resume:
      "La commande des deux lots de chêne est actée pour cette semaine, pour 4 800 euros : passé le 15 octobre, le créneau de l'Hôtel du Port serait perdu. La pose du 20 octobre n'est pas garantie — Julien est en arrêt jusqu'à la fin du mois, et speaker_2 refait le planning d'ici mercredi. La boulangerie Martin demande 15 % de remise pour le comptoir et les trois présentoirs ; le devis part avant jeudi. La réparation de la plaqueuse coûterait 1 400 euros : réparer ou remplacer, rien n'est tranché, on en reparle lundi.",
    sujets: [
      {
        sujet: "Commande de chêne",
        synthese:
          "La Scierie du Bessin annonce trois semaines de délai. speaker_2 rappelle que sans commande avant le 15 octobre, le créneau de l'Hôtel du Port est perdu ; le devis est de 4 800 euros pour les deux lots. La commande est décidée.",
        citation: "La Scierie du Bessin annonce trois semaines de délai sur le chêne",
        debut_ms: 14_000,
      },
      {
        sujet: "Boulangerie Martin",
        synthese:
          "speaker_3 a rencontré Paul Martin, qui veut refaire le comptoir et trois présentoirs et demande une remise si les deux se font ensemble. speaker_1 trouve la remise élevée et préfère regarder ce qui peut être fait sur la pose. Le devis sera préparé avant jeudi.",
        citation: "",
      },
      {
        sujet: "Pose à l'Hôtel du Port",
        synthese:
          "La pose est prévue le 20 octobre, mais avec un poseur en moins speaker_2 ne garantit pas la date. Le planning est à refaire, et l'hôtel sera prévenu.",
        citation: "",
      },
    ],
    decisions: [
      {
        decision: "Commander les deux lots de chêne cette semaine",
        contexte: "Trois semaines de délai à la scierie",
        qui: "speaker_1",
        citation: "c'est acté, on commande les deux lots de chêne cette semaine",
        debut_ms: 40_000,
      },
    ],
    actions: [
      {
        action: "Passer la commande de chêne à la Scierie du Bessin",
        type: "tache",
        responsable: "speaker_2",
        echeance: "avant mercredi",
        echeance_iso: "2026-10-07",
        objet_message: "",
        brouillon: "",
        qui: "speaker_1",
        citation: "Karim, tu passes la commande avant mercredi",
        debut_ms: 49_000,
      },
      {
        action: "Rappeler Paul Martin pour valider les dimensions du comptoir",
        type: "relance",
        responsable: "speaker_3",
        echeance: "vendredi",
        echeance_iso: "2026-10-09",
        objet_message: "",
        brouillon: "",
        qui: "speaker_3",
        citation: "",
        citation_absente: true,
      },
      {
        action: "Écrire à l'Hôtel du Port pour confirmer la date de pose",
        type: "message",
        responsable: "speaker_1",
        echeance: "",
        echeance_iso: "",
        objet_message: "Confirmation de la pose du 20 octobre",
        brouillon:
          "Nous vous confirmons la pose prévue le 20 octobre. Nous serons deux poseurs au lieu de trois : la journée sera un peu plus longue, sans conséquence pour votre ouverture.",
        qui: "speaker_1",
        citation: "j'écris à l'hôtel pour confirmer la date du 20 octobre",
        debut_ms: 160_000,
      },
      {
        action: "Préparer le devis de la boulangerie Martin",
        type: "devis",
        responsable: "speaker_3",
        echeance: "avant jeudi",
        echeance_iso: "2026-10-08",
        objet_message: "",
        brouillon: "",
        qui: "speaker_3",
        citation: "Je prépare le devis pour la boulangerie Martin avant jeudi",
        debut_ms: 95_000,
      },
    ],
    chiffres: [
      {
        valeur: "4 800 euros",
        objet: "Devis de la scierie pour les deux lots de chêne",
        qui: "speaker_2",
        citation: "Le devis de la scierie est à 4 800 euros pour les deux lots",
        debut_ms: 31_000,
      },
    ],
    suites_commerciales: [
      {
        societe: "Boulangerie Martin",
        interlocuteur: "Paul Martin",
        telephone: "02 31 55 01 01",
        courriel: "",
        courriel_absent: true,
        besoin: "Refaire le comptoir et trois présentoirs",
        suite: "Devis avant jeudi",
        qui: "speaker_3",
        citation: "il veut refaire le comptoir et trois présentoirs",
        debut_ms: 65_000,
      },
    ],
    points_vigilance: ["Julien est en arrêt jusqu'à la fin du mois : speaker_2 ne garantit pas la date de pose de l'Hôtel du Port."],
    points_ouverts: ["Réparer encore la plaqueuse de chants, ou la remplacer ?"],
    montants_a_verifier: ["1 400 euros"],
    noms_proposes: [{ locuteur: "speaker_3", nom: "Claire", citation: "Claire, la boulangerie Martin ?" }],
  },
  creditsDebites: 10,
  erreur: null,
  auteur: "Marie Durand",
  userId: null,
  visibilite: "entreprise",
  sujetUserId: null,
  creeLe: "2026-10-05T07:00:00.000Z",
  majLe: "2026-10-05T07:12:00.000Z",
};

/**
 * Un enregistrement de silence, fabriqué dans le navigateur.
 *
 * Il ne sert qu'à faire répondre le lecteur : « écouter ce passage » se place à
 * l'instant demandé, ce qui se vérifie sans son. Aucun fichier n'est livré avec
 * l'application pour cela.
 */
function silence(secondes: number): string {
  const frequence = 8_000;
  const echantillons = secondes * frequence;
  const tampon = new ArrayBuffer(44 + echantillons);
  const vue = new DataView(tampon);
  const ecrire = (position: number, texte: string) => {
    for (let i = 0; i < texte.length; i++) vue.setUint8(position + i, texte.charCodeAt(i));
  };
  ecrire(0, "RIFF");
  vue.setUint32(4, 36 + echantillons, true);
  ecrire(8, "WAVEfmt ");
  vue.setUint32(16, 16, true);
  vue.setUint16(20, 1, true); // PCM
  vue.setUint16(22, 1, true); // mono
  vue.setUint32(24, frequence, true);
  vue.setUint32(28, frequence, true);
  vue.setUint16(32, 1, true);
  vue.setUint16(34, 8, true); // 8 bits
  ecrire(36, "data");
  vue.setUint32(40, echantillons, true);
  // Le silence d'un WAV 8 bits est à mi-course, pas à zéro.
  new Uint8Array(tampon, 44).fill(128);
  return URL.createObjectURL(new Blob([tampon], { type: "audio/wav" }));
}

export function TemoinCompteRendu() {
  const [audio, setAudio] = useState<string | undefined>(undefined);

  useEffect(() => {
    const adresse = silence(220);
    // Fabriqué après le montage : `URL.createObjectURL` n'existe pas au rendu
    // serveur, et l'adresse doit être rendue quand la planche se ferme.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAudio(adresse);
    return () => URL.revokeObjectURL(adresse);
  }, []);

  return (
    <Suspense fallback={null}>
      <FicheSession initiale={SEANCE} lecteur="Marie Durand" audioSrc={audio ?? "about:blank"} />
    </Suspense>
  );
}
