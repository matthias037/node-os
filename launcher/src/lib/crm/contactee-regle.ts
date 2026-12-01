/**
 * La règle « Nouvelle → Contactée », sans réseau : éprouvée par
 * `tests/crm-contactee.test.mts` (21/10/2026).
 *
 * Une piste ne passe « Contactée » que si elle est « Nouvelle » ET que son
 * adresse est parmi celles à qui le message est parti, à la casse près. Toute
 * autre piste garde son état : on ne fait jamais redescendre une piste
 * qualifiée, à entretenir ou sans suite parce qu'on lui a écrit.
 */
export function pistesAPasserContactees(
  pistes: ReadonlyArray<{ name: string; status: string; email?: string | null }>,
  adresses: readonly string[],
  /** La piste dont la fiche a envoyé le message, adresse ou non. */
  pisteDuDocument?: string,
): string[] {
  const visees = new Set(adresses.map((a) => a.trim().toLowerCase()).filter(Boolean));
  return pistes
    .filter(
      (p) =>
        p.status === "New" &&
        (visees.has(String(p.email ?? "").trim().toLowerCase()) || (pisteDuDocument !== undefined && p.name === pisteDuDocument)),
    )
    .map((p) => p.name);
}
