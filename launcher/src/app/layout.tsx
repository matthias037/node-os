import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Inter, Manrope, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ConsentementProvider } from "@/components/rgpd/consentement-provider";
import { BanniereCookies } from "@/components/rgpd/banniere-cookies";
import { MesureAudience } from "@/components/rgpd/mesure-audience";
import { SuiviVisite } from "@/components/audience/suivi-visite";
import { VisiteGuidee } from "@/components/visite/visite-guidee";
import { SuiviNavigation } from "@/components/navigation/suivi-navigation";
import { Pouls } from "@/components/telemetrie/pouls";
import { Accompagnement } from "@/components/accompagnement/accompagnement";
import { LanceurDeGuides } from "@/components/formations/lanceur-de-guides";
import { urlPublique } from "@/lib/site-url";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

/**
 * Polices de la VITRINE (21/10/2026, demande de Matthias : « change la typo […]
 * inspire-toi de Hirael USD Halo ») : Manrope pour les titres, Inter pour le
 * texte. `preload: false` : le logiciel connecté ne les emploie pas, il ne les
 * télécharge jamais ; les pages publiques les reçoivent à leur premier titre.
 */
const titres = Manrope({ variable: "--font-manrope", subsets: ["latin"], display: "swap", preload: false });
const texte = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap", preload: false });

/**
 * Métadonnées communes à toutes les pages.
 *
 * ── `metadataBase` ──────────────────────────────────────────────────────────
 *
 * Sans elle, les adresses relatives des balises Open Graph (`/opengraph-image`)
 * et de l'adresse canonique restent relatives dans le HTML — et un réseau
 * social, qui lit la balise hors de tout contexte, n'affiche rien. C'est la
 * seule raison d'être de cette ligne, et elle suffit à faire apparaître
 * l'image de partage.
 *
 * ⚠️  Le titre par défaut est celui du PRODUIT connecté. La page publique
 *     définit le sien, avec les mots que quelqu'un tape dans un moteur de
 *     recherche ; ici, on nomme seulement l'application.
 */
/**
 * Fenêtre d'affichage.
 *
 * `viewportFit: "cover"` fait couvrir l'encoche et la barre de geste des
 * téléphones : c'est ce qui rend `env(safe-area-inset-*)` non nul, et donc ce
 * qui permet à la barre de raccourcis du bas et à l'assistant flottant de ne
 * pas se retrouver sous la barre de retour à l'accueil d'iOS.
 *
 * ⚠️  Pas de `maximumScale: 1` ni de `userScalable: false` : bloquer le zoom
 *     est un manquement d'accessibilité (WCAG 1.4.4), et inutile — le zoom
 *     intempestif d'iOS à la saisie est fermé par la taille de police des
 *     champs (voir `globals.css`), pas par une interdiction.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f6f8",
};

export const metadata: Metadata = {
  metadataBase: new URL(urlPublique()),
  title: { default: "NØDE OS", template: "%s — NØDE OS" },
  description: "Le poste de travail unifié de votre entreprise.",
  applicationName: "NØDE OS",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className={`${jakarta.variable} ${titres.variable} ${texte.variable} h-full`}>
      <body className="min-h-full font-sans antialiased">
        {/* ── Consentement AU-DESSUS de tout le reste ──────────────────
            La bannière et le chargeur de mesure doivent partager le même état,
            et ce chargeur ne doit rien injecter tant que le choix n'est pas
            connu. Les envelopper ici garantit qu'aucune page n'échappe à la
            règle — y compris celles qui ne sont pas dans le gabarit produit. */}
        <ConsentementProvider>
          <AuthProvider>
            {children}
            {/* Les pages vues dans cet onglet, pour le bouton « Retour ».
                Rien ne sort du navigateur (`sessionStorage`), rien ne survit
                à l'onglet : ce n'est pas une mesure, aucun accord requis. */}
            <Suspense fallback={null}>
              <SuiviNavigation />
            </Suspense>
            {/* Le temps passé et le « en ligne » de /admin : un booléen par
                minute, des totaux sans nom en base (`lib/admin/presence.ts`). */}
            <Pouls />
            {/* La mise en route, en bas à droite : montée ici pour suivre la
                personne d'un logiciel à l'autre (`accompagnement.tsx`). */}
            <Accompagnement />
            {/* La visite guidée vit ICI et non dans une page : elle traverse
                plusieurs écrans, et doit survivre à la navigation. Elle ne
                demande rien au serveur hors des écrans qui ont une visite. */}
            <VisiteGuidee />
            {/* Les guides à la demande : une visite lancée des Formations, le
                « Montrez-moi » d'un exercice (`lanceur-de-guides.tsx`). */}
            <LanceurDeGuides />
          </AuthProvider>
          <BanniereCookies />
          {/* Comptage maison : il voit TOUS les visiteurs, y compris ceux qui
              refusent Google. C'est lui qui alimente /admin. */}
          <SuiviVisite />
          {/* Le domaine racine vient du SERVEUR : le composant client doit
              pouvoir refuser de se charger sur le sous-domaine d'un client,
              dont le seul nom d'hôte révélerait l'identité à Google. */}
          <MesureAudience
            domaineRacine={(process.env.NODE_OS_DOMAIN ?? "").trim().toLowerCase()}
          />
        </ConsentementProvider>
      </body>
    </html>
  );
}
