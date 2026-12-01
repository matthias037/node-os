/**
 * Titre + sous-titre d'une page du launcher.
 *
 * `action` accueille L'ACTION PRINCIPALE de l'écran, et elle seule. Placée là,
 * elle occupe toujours le même point de la page d'un logiciel à l'autre : le
 * client apprend le geste une fois et le retrouve partout.
 *
 * Sur mobile, l'en-tête passe en colonne — un bouton comprimé à côté d'un titre
 * tronqué se rate systématiquement au pouce.
 */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="animate-rise flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="space-y-1.5">
        <h2 className="text-2xl font-semibold tracking-tight text-ink">{title}</h2>
        <p className="text-sm text-ink-muted">{description}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
