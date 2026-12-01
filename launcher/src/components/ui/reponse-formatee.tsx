"use client";

import { useState } from "react";
import { Check, Copy, Code2, ExternalLink, Link2 } from "lucide-react";
import { copierTexte } from "@/lib/navigateur";

/**
 * Le texte d'un modèle, rendu — gras, listes, liens, code.
 *
 * ── Pourquoi ce fichier a quitté `components/conversation/` ─────────────────
 *
 * L'atelier (`/autopilot`) affichait la réponse de l'agent en TEXTE BRUT :
 *
 *     <div className="… whitespace-pre-wrap">{bloc.texte}</div>
 *
 * Un modèle écrit du markdown, toujours. La personne lisait donc littéralement
 * « **Lire** : les devis, factures… », astérisques comprises, sur toute la
 * hauteur de la réponse. Signalé par le propriétaire, qui a d'abord cru à un
 * problème de ton : c'était un problème de rendu.
 *
 * La conversation, elle, rendait déjà correctement. Le composant est donc
 * remonté ici plutôt que recopié — le dépôt a déjà payé cette leçon avec
 * `RetourAuHub`, dont quatre copies vivaient leur vie chacune de leur côté.
 *
 * ⚠️  Le rendu doit supporter le FLUX. Le texte arrive jeton par jeton : un
 *     « **Lire » sans sa fermeture reste littéral une fraction de seconde, puis
 *     bascule en gras quand les deux astérisques suivantes arrivent. C'est
 *     voulu — masquer les fragments incomplets ferait clignoter la réponse.
 */

/** Helper to strip emojis & decorative unicode symbols */
function stripEmojis(str: string): string {
  if (!str) return "";
  return str
    .replace(/(?:\d|#|\*)\uFE0F?\u20E3/g, "")
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu, "")
    .replace(/[👋🔹🛠️🚀📌✅❌⚡💡✨]/g, "")
    .trim();
}

/** Utility to render bold text **text**, inline code `code`, and CLICKABLE MARKDOWN LINKS [text](url) */
function renderFormattedText(text: string) {
  const clean = stripEmojis(text);
  const parts = clean.split(/(\[.*?\]\(https?:\/\/.*?\)|\[.*?\]\(.*?\)|`.*?`|\*\*.*?\*\*)/g);

  return parts.map((part, i) => {
    // 1. Markdown link [Text](URL)
    const linkMatch = part.match(/^\[(.*?)\]\((.*?)\)$/);
    if (linkMatch) {
      const linkText = linkMatch[1];
      const linkUrl = linkMatch[2];
      return (
        <a
          key={i}
          href={linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent font-semibold underline decoration-[var(--color-fil)] underline-offset-2 hover:text-accent-hover transition-colors inline-flex items-center gap-1 mx-0.5"
        >
          <span>{linkText}</span>
          <ExternalLink className="size-3 shrink-0 inline text-accent" />
        </a>
      );
    }

    // 2. Bold text **text**
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-bold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }

    // 3. Inline code `code`
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={i}
          className="rounded-md border border-line-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-ink"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return part;
  });
}

/** Renders clean GitHub Markdown tables as styled HTML <table> components */
function renderMarkdownTable(lines: string[], keyIdx: number) {
  if (lines.length < 2) return null;

  const rawHeaders = lines[0].split("|").slice(1, -1).map((s) => s.trim());
  const rowLines = lines.filter((l, i) => i !== 1 && l.includes("|")); // Skip delimiter row |---|---|
  const headers = rawHeaders;
  const rows = rowLines.slice(1).map((rowStr) =>
    rowStr
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );

  return (
    <div key={keyIdx} className="my-4 overflow-x-auto rounded-xl border border-line shadow-2xs">
      <table className="w-full text-left text-xs border-collapse font-sans">
        <thead className="bg-surface-2/90 text-ink font-bold border-b border-line">
          <tr>
            {headers.map((h, i) => (
              <th
                key={i}
                className="px-3.5 py-2.5 font-bold text-ink border-r last:border-r-0 border-line"
              >
                {renderFormattedText(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line bg-surface">
          {rows.map((row, rIdx) => (
            <tr key={rIdx} className="hover:bg-surface-2/70 transition-colors">
              {row.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  className="px-3.5 py-2.5 text-ink border-r last:border-r-0 border-line"
                >
                  {renderFormattedText(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FormattedResponse({ content }: { content: string }) {
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  const handleCopyCode = (codeText: string, id: string) => {
    void copierTexte(codeText);
    setCopiedCodeId(id);
    setTimeout(() => setCopiedCodeId(null), 2000);
  };

  // Strip <Sequence>...</Sequence> blocks from body text so only 1 single top plan is rendered
  const cleanBodyText = content.replace(/<Sequence>[\s\S]*?<\/Sequence>/gi, "").trim();

  // Clean raw content by stripping emojis
  const cleanContent = stripEmojis(cleanBodyText);

  // Split content by code blocks ```lang ... ```
  const parts = cleanContent.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-4 font-sans text-xs leading-relaxed text-ink">
      {parts.map((part, idx) => {
        if (!part) return null;

        // Code block match ```lang ... ```
        if (part.startsWith("```") && part.endsWith("```")) {
          const firstLineEnd = part.indexOf("\n");
          let language = "text";
          let codeBody = part.slice(3, -3).trim();

          if (firstLineEnd !== -1) {
            language = part.slice(3, firstLineEnd).trim() || "text";
            codeBody = part.slice(firstLineEnd + 1, -3).trim();
          }

          // Pretty format JSON if applicable
          let formattedCode = codeBody;
          if (
            language.toLowerCase() === "json" ||
            codeBody.startsWith("{") ||
            codeBody.startsWith("[")
          ) {
            try {
              const parsed = JSON.parse(codeBody);
              formattedCode = JSON.stringify(parsed, null, 2);
              language = "json";
            } catch {
              // keep original text if JSON parse fails
            }
          }

          const codeId = `code-${idx}`;
          const isCopied = copiedCodeId === codeId;

          return (
            <div
              key={idx}
              className="my-4 overflow-hidden rounded-2xl border border-line bg-surface-2"
            >
              {/* Code Box Header */}
              <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2 text-[11px] font-mono text-ink-muted">
                <div className="flex items-center gap-2">
                  <Code2 className="size-3.5 text-ink-faint" />
                  <span className="font-semibold uppercase tracking-wider text-ink-faint">
                    {language}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyCode(formattedCode, codeId)}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10px] text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
                >
                  {isCopied ? (
                    <Check className="size-3 text-[var(--color-ok)]" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                  <span>{isCopied ? "Copié !" : "Copier le code"}</span>
                </button>
              </div>

              {/* Code Snippet Body */}
              <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed text-ink">
                <code>{formattedCode}</code>
              </pre>
            </div>
          );
        }

        // Tokenize lines into regular lines & markdown table blocks
        const lines = part.split("\n");
        const blocks: Array<{ type: "line" | "table"; content: string[]; key: string }> = [];
        let currentTableLines: string[] = [];

        lines.forEach((line, lineIdx) => {
          const trimmed = line.trim();
          if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
            currentTableLines.push(trimmed);
          } else {
            if (currentTableLines.length > 0) {
              blocks.push({ type: "table", content: [...currentTableLines], key: `tbl-${lineIdx}` });
              currentTableLines = [];
            }
            blocks.push({ type: "line", content: [line], key: `ln-${lineIdx}` });
          }
        });
        if (currentTableLines.length > 0) {
          blocks.push({ type: "table", content: [...currentTableLines], key: `tbl-end` });
        }

        return (
          <div key={idx} className="space-y-2.5">
            {blocks.map((block, bIdx) => {
              if (block.type === "table") {
                return renderMarkdownTable(block.content, bIdx);
              }

              const line = block.content[0];
              const trimmed = stripEmojis(line.trim());
              if (!trimmed) return <div key={bIdx} className="h-1" />;

              // Horizontal Rule
              if (trimmed === "---" || trimmed === "***") {
                return <hr key={bIdx} className="my-5 border-line" />;
              }

              // Special Aesthetic Section: Sources et Références
              if (
                trimmed.toLowerCase().includes("sources et références") ||
                trimmed.toLowerCase().includes("sources & références")
              ) {
                return (
                  <div
                    key={bIdx}
                    className="mt-6 mb-2 flex items-center gap-2 border-b border-line pb-2 text-ink font-bold text-sm"
                  >
                    <Link2 className="size-4 text-accent shrink-0" />
                    <span>Sources et Références Web</span>
                  </div>
                );
              }

              // Headings (H1 to H4)
              if (trimmed.startsWith("#### ")) {
                return (
                  <h4 key={bIdx} className="mt-4 text-xs font-bold text-ink tracking-tight">
                    {renderFormattedText(trimmed.replace(/^####\s+/, ""))}
                  </h4>
                );
              }
              if (trimmed.startsWith("### ")) {
                return (
                  <h3 key={bIdx} className="mt-5 text-sm font-bold text-ink tracking-tight">
                    {renderFormattedText(trimmed.replace(/^###\s+/, ""))}
                  </h3>
                );
              }
              if (trimmed.startsWith("## ")) {
                return (
                  <h2 key={bIdx} className="mt-6 text-base font-bold text-ink tracking-tight border-b border-line pb-1.5">
                    {renderFormattedText(trimmed.replace(/^##\s+/, ""))}
                  </h2>
                );
              }
              if (trimmed.startsWith("# ")) {
                return (
                  <h1 key={bIdx} className="mt-6 text-lg font-extrabold text-ink tracking-tight">
                    {renderFormattedText(trimmed.replace(/^#\s+/, ""))}
                  </h1>
                );
              }

              // Quotes / Callouts
              if (trimmed.startsWith("> ")) {
                return (
                  <blockquote
                    key={bIdx}
                    className="my-3 border-l-3 border-accent bg-accent-soft px-4 py-2.5 rounded-r-2xl text-ink text-[11.5px] leading-relaxed"
                  >
                    {renderFormattedText(trimmed.replace(/^>\s+/, ""))}
                  </blockquote>
                );
              }

              // Bullet points
              if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
                return (
                  <div key={bIdx} className="flex items-start gap-2.5 pl-1.5 text-ink">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                    <span className="leading-relaxed">{renderFormattedText(trimmed.slice(2))}</span>
                  </div>
                );
              }

              // ⚠️  Il y avait ici un rendu spécial « Données issues de … »,
              //     encadré et frappé d'une icône de base de données. Il donnait
              //     à des chiffres INVENTÉS par le navigateur l'apparence d'un
              //     extrait du logiciel du client. Retiré avec la fabrication
              //     elle-même : aucune mise en forme ne doit pouvoir faire
              //     passer du texte de modèle pour une lecture de base.

              // Normal Paragraph
              return (
                <p key={bIdx} className="text-ink leading-relaxed font-normal">
                  {renderFormattedText(line)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
