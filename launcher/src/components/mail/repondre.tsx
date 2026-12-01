"use client";

import { useCallback, useState } from "react";
import { CornerUpLeft, Forward, Users2 } from "lucide-react";
import { Button } from "@/components/erp/button";
import {
  FormulaireMessage,
  type Expediteur,
  type FormeEnvoi,
} from "@/components/mail/formulaire-message";

/**
 * Répondre, répondre à tous, transférer.
 *
 * ── Ce composant ne contient plus de formulaire ─────────────────────────────
 *
 * Il en portait une copie, à quatre-vingt-dix pour cent identique à celle d'un
 * message neuf. Les deux vivent désormais dans `FormulaireMessage` : c'est lui
 * qui porte la règle « on annonce l'état de la FILE, jamais le 200 HTTP », et
 * deux copies auraient donné deux endroits où l'oublier.
 *
 * Il reste ici ce qui est PROPRE à la réponse : le choix de la forme, et le
 * calcul des destinataires initiaux.
 *
 * ── Ce que ce composant ne décide PAS ───────────────────────────────────────
 *
 * Ni la citation, ni l'objet, ni la signature, ni l'expéditeur réel. Les quatre
 * sont composés au serveur, à partir du message d'origine qu'il relit lui-même.
 * Les envoyer d'ici les rendrait falsifiables par un appel forgé — et pour la
 * citation, cela ferait repasser du HTML venu de l'extérieur par une zone de
 * saisie.
 */
export function Repondre({
  message,
  expediteurs,
  boiteParDefaut,
}: {
  message: {
    id: string;
    objet: string;
    expediteur: string;
    destinataires: string | null;
    copie: string | null;
    aDesPiecesJointes: boolean;
  };
  expediteurs: Expediteur[];
  boiteParDefaut: string | null;
}) {
  const [forme, setForme] = useState<FormeEnvoi | null>(null);
  const [destinataires, setDestinataires] = useState("");
  const [copie, setCopie] = useState("");

  const ouvrir = useCallback(
    (f: FormeEnvoi, tous: boolean) => {
      setForme(f);
      if (f === "reponse") {
        setDestinataires(message.expediteur);
        // « Répondre à tous » reprend les destinataires d'origine EN COPIE, en
        // retirant celui à qui l'on répond déjà.
        //
        // ⚠️  La comparaison est une ÉGALITÉ sur l'adresse extraite, pas un
        //     `includes` : « jean@x.fr » est contenu dans
        //     « jean@x.fr.exemple.com », et un `includes` aurait silencieusement
        //     retiré un destinataire légitime de la copie.
        const expediteur = message.expediteur.trim().toLowerCase();
        setCopie(
          tous
            ? [message.destinataires, message.copie]
                .filter(Boolean)
                .join(", ")
                .split(/[,;]+/)
                .map((a) => a.trim())
                .filter((a) => {
                  if (!a) return false;
                  const entre = a.match(/<([^>]+)>/);
                  const nue = (entre ? entre[1] : a).trim().toLowerCase();
                  return nue !== expediteur;
                })
                .join(", ")
            : "",
        );
      } else {
        setDestinataires("");
        setCopie("");
      }
    },
    [message],
  );

  if (!forme) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => ouvrir("reponse", false)}>
          <CornerUpLeft className="size-3.5" />
          Répondre
        </Button>
        <Button variant="secondary" onClick={() => ouvrir("reponse", true)}>
          <Users2 className="size-3.5" />
          Répondre à tous
        </Button>
        <Button variant="secondary" onClick={() => ouvrir("transfert", false)}>
          <Forward className="size-3.5" />
          Transférer
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">
        {forme === "reponse" ? "Votre réponse" : "Transférer ce message"} — le
        message d&apos;origine sera cité sous votre texte, et l&apos;objet
        deviendra «&nbsp;{forme === "reponse" ? "Re" : "Tr"} : {message.objet}&nbsp;».
      </p>
      <FormulaireMessage
        forme={forme}
        expediteurs={expediteurs}
        boiteParDefaut={boiteParDefaut}
        destinatairesInitiaux={destinataires}
        copieInitiale={copie}
        origine={message.id}
        reprendrePiecesJointes={message.aDesPiecesJointes}
        onEnvoye={() => setForme(null)}
        onAnnuler={() => setForme(null)}
      />
    </div>
  );
}
