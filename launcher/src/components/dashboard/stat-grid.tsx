"use client";

import { useEffect, useState } from "react";
import {
  FileText,
  Handshake,
  Sparkles,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { getCount } from "@/lib/frappe";
import { useCountUp } from "@/lib/use-count-up";

interface StatSpec {
  id: string;
  label: string;
  /** Frappe doctype. Missing app or missing permission => the tile shows "—". */
  doctype: string;
  filters?: Record<string, unknown>;
  icon: LucideIcon;
  /** Where the tile sends you in the underlying Frappe app. */
  href: string;
  /** Soft colour pairing for the icon chip — one hue per business domain. */
  tone: string;
}

const stats: StatSpec[] = [
  {
    id: "leads",
    label: "Pistes ouvertes",
    doctype: "CRM Lead",
    filters: { converted: 0 },
    icon: Sparkles,
    href: "/crm/pistes",
    tone: "bg-sky-50 text-sky-600",
  },
  {
    id: "deals",
    label: "Affaires en cours",
    doctype: "CRM Deal",
    icon: Handshake,
    href: "/crm/affaires",
    tone: "bg-violet-50 text-violet-600",
  },
  {
    id: "customers",
    label: "Clients",
    doctype: "Customer",
    icon: UserRound,
    href: "/app/customer",
    tone: "bg-emerald-50 text-emerald-600",
  },
  {
    id: "unpaid",
    label: "Factures impayées",
    doctype: "Sales Invoice",
    filters: { status: "Unpaid" },
    icon: FileText,
    href: "/app/sales-invoice?status=Unpaid",
    tone: "bg-amber-50 text-amber-600",
  },
];

type Counts = Record<string, number | null>;

function StatTile({
  stat,
  value,
  loading,
  index,
}: {
  stat: StatSpec;
  value: number | null | undefined;
  loading: boolean;
  index: number;
}) {
  const unavailable = !loading && (value === null || value === undefined);
  const animated = useCountUp(unavailable || loading ? null : (value as number));
  const Icon = stat.icon;

  return (
    <a
      href={stat.href}
      style={{ "--delay": `${index * 45}ms` } as React.CSSProperties}
      title={
        unavailable
          ? `Indicateur indisponible (doctype ${stat.doctype})`
          : undefined
      }
      className="animate-rise group rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-1 hover:border-line-strong hover:shadow-[0_12px_28px_rgba(16,24,40,0.10)]"
    >
      <div className="flex items-center justify-between">
        <p className="text-sm text-ink-muted">{stat.label}</p>
        <span
          className={`grid size-7 place-items-center rounded-lg transition-transform duration-300 ease-out group-hover:scale-110 ${stat.tone}`}
        >
          <Icon className="size-3.5" />
        </span>
      </div>

      {loading ? (
        <div className="skeleton mt-3 h-8 w-16 rounded" />
      ) : (
        <p className="mt-2 text-3xl font-semibold tabular-nums text-ink">
          {unavailable ? (
            <span className="text-ink-faint">—</span>
          ) : (
            new Intl.NumberFormat("fr-FR").format(animated ?? 0)
          )}
        </p>
      )}
    </a>
  );
}

export function StatGrid() {
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all(
      stats.map(async (stat) => {
        const value = await getCount(stat.doctype, stat.filters);
        return [stat.id, value] as const;
      }),
    ).then((entries) => {
      if (!cancelled) setCounts(Object.fromEntries(entries));
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat, index) => (
        <StatTile
          key={stat.id}
          stat={stat}
          index={index}
          loading={counts === null}
          value={counts?.[stat.id]}
        />
      ))}
    </div>
  );
}
