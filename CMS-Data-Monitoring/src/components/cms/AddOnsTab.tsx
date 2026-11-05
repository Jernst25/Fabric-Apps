import { useMemo, useState } from "react";
import { Check, ExternalLink, Search, X } from "lucide-react";
import type { AddOnItem, AddOnsResult, AddOnStatus } from "@/lib/cms/addons";
import { cmsUrl } from "@/lib/cms/utils";
import { KpiCard } from "./KpiCard";
import { FilterPill } from "./FilterPill";
import { FilterRibbon } from "./FilterRibbon";
import { EmptyState } from "./DataStates";
import { cn } from "@/lib/utils";

const REGION_FILTERS = ["All", "DL Europe", "DL US"];
const REALIZED_FILTERS = ["All", "Unrealized", "Realized"] as const;
type RealizedFilter = (typeof REALIZED_FILTERS)[number];
type Isolate = "none" | "flagged" | "missingFinancials" | "missingCapitalStructure" | "missingBoth";

const STATUS_STYLES: Record<AddOnStatus, string> = {
    "Missing Both": "bg-[color:var(--color-sev-high-bg)] text-[color:var(--color-sev-high)]",
    "Missing Financials": "bg-[color:var(--color-sev-medium-bg)] text-[color:var(--color-sev-medium)]",
    "Missing Capital Structure": "bg-[color:var(--color-sev-medium-bg)] text-[color:var(--color-sev-medium)]",
    Complete: "bg-[color:var(--color-status-approved-bg)] text-[color:var(--color-status-approved)]",
};

/** `date` is a plain "YYYY-MM-DD" string — format without going through Date/timezone parsing. */
function formatDate(date: string): string {
    const [year, month, day] = date.split("-");
    return `${Number(month)}/${Number(day)}/${year}`;
}

function matchesIsolate(item: AddOnItem, isolate: Isolate, showComplete: boolean): boolean {
    switch (isolate) {
        case "flagged":
            return item.status !== "Complete";
        case "missingFinancials":
            return !item.hasFinancials;
        case "missingCapitalStructure":
            return !item.hasCapitalStructure;
        case "missingBoth":
            return item.status === "Missing Both";
        default:
            return showComplete || item.status !== "Complete";
    }
}

function PresenceCell({ present }: { present: boolean }) {
    return present ? (
        <span className="inline-flex items-center gap-xs text-[color:var(--color-status-approved)]">
            <Check className="icon-size-100" aria-hidden="true" /> Present
        </span>
    ) : (
        <span className="inline-flex items-center gap-xs font-medium text-[color:var(--color-sev-high)]">
            <X className="icon-size-100" aria-hidden="true" /> Missing
        </span>
    );
}

type BadgeSize = "default" | "compact" | "tag";

const BADGE_SIZE: Record<BadgeSize, string> = {
    default: "text-200 px-s py-xxs",
    compact: "text-100 px-xs py-xxs",
    // Deal-name flags (Swiss Held, Not On Blotter, ...): smallest, so they sit beside the name without crowding it.
    tag: "text-[9px] leading-[12px] px-xxs py-0 tracking-wide",
};

function Badge({ className, children, size = "default" }: { className: string; children: string; size?: BadgeSize }) {
    return <span className={cn(BADGE_SIZE[size], "rounded font-medium whitespace-nowrap", className)}>{children}</span>;
}

export function AddOnsTab({ data }: { data: AddOnsResult }) {
    const [regionFilter, setRegionFilter] = useState("All");
    const [realizedFilter, setRealizedFilter] = useState<RealizedFilter>("All");
    const [troubledOnly, setTroubledOnly] = useState(false);
    const [excludedOnly, setExcludedOnly] = useState(false);
    const [swissOnly, setSwissOnly] = useState(false);
    const [showComplete, setShowComplete] = useState(false);
    const [isolate, setIsolate] = useState<Isolate>("none");
    const [search, setSearch] = useState("");

    // Page filters (everything except the status isolation) — the KPIs count from this set.
    const filtered = useMemo(
        () =>
            data.items.filter((d) => {
                if (regionFilter === "DL Europe" && !d.euInvested) return false;
                if (regionFilter === "DL US" && d.euInvested) return false;
                if (realizedFilter !== "All" && d.realizedStatus !== realizedFilter) return false;
                // Troubled Credit and Excluded are included by default — either pill excludes them when on.
                if (troubledOnly && d.troubledCredit) return false;
                if (excludedOnly && d.excluded) return false;
                if (swissOnly && !d.swissHeld) return false;
                if (search) {
                    const q = search.toLowerCase();
                    if (
                        !d.deal.toLowerCase().includes(q) &&
                        !d.person.toLowerCase().includes(q) &&
                        !d.dealSrmId.toLowerCase().includes(q) &&
                        !d.fullCode.toLowerCase().includes(q)
                    ) {
                        return false;
                    }
                }
                return true;
            }),
        [data, regionFilter, realizedFilter, troubledOnly, excludedOnly, swissOnly, search],
    );

    const rows = useMemo(() => filtered.filter((d) => matchesIsolate(d, isolate, showComplete)), [filtered, isolate, showComplete]);
    // Deals with no Deal Blotter record are listed in their own section below the main table.
    const blotterRows = useMemo(() => rows.filter((d) => d.inBlotter), [rows]);
    const offBlotterRows = useMemo(() => rows.filter((d) => !d.inBlotter), [rows]);

    const kpis = useMemo(() => {
        const flagged = filtered.filter((d) => d.status !== "Complete");
        return {
            tracked: filtered.length,
            flagged: flagged.length,
            flaggedDeals: new Set(flagged.map((d) => d.dealSrmId)).size,
            missingFinancials: filtered.filter((d) => !d.hasFinancials).length,
            missingCapitalStructure: filtered.filter((d) => !d.hasCapitalStructure).length,
            missingBoth: filtered.filter((d) => d.status === "Missing Both").length,
        };
    }, [filtered]);

    const toggleIsolate = (target: Isolate) => setIsolate((v) => (v === target ? "none" : target));

    return (
        <div className="space-y-l">
            <FilterRibbon>
                {REGION_FILTERS.map((f) => (
                    <FilterPill key={f} active={regionFilter === f} onClick={() => setRegionFilter(f)}>
                        {f}
                    </FilterPill>
                ))}
                <span className="w-px self-stretch bg-border" aria-hidden="true" />
                {REALIZED_FILTERS.map((f) => (
                    <FilterPill key={f} active={realizedFilter === f} onClick={() => setRealizedFilter(f)}>
                        {f}
                    </FilterPill>
                ))}
                <span className="w-px self-stretch bg-border" aria-hidden="true" />
                <FilterPill active={troubledOnly} onClick={() => setTroubledOnly((v) => !v)}>Troubled Credit</FilterPill>
                <FilterPill active={excludedOnly} onClick={() => setExcludedOnly((v) => !v)}>Excluded</FilterPill>
                <FilterPill active={swissOnly} onClick={() => setSwissOnly((v) => !v)}>Swiss Held</FilterPill>
                <FilterPill active={showComplete} onClick={() => setShowComplete((v) => !v)}>Show Complete</FilterPill>
                <div className="ml-auto flex items-center gap-m">
                    <div className="relative">
                        <Search className="icon-size-100 absolute left-s top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search deal, code or person…"
                            className="rounded-sm border border-input bg-card pl-[28px] pr-m py-xs text-200 min-w-[220px]"
                        />
                    </div>
                    <span className="text-200 text-muted-foreground whitespace-nowrap">{rows.length} add-ons shown</span>
                </div>
            </FilterRibbon>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-m">
                <KpiCard
                    label="Add-Ons Flagged"
                    value={kpis.flagged}
                    subtext={`${kpis.flaggedDeals} deals · of ${kpis.tracked} tracked`}
                    onClick={() => toggleIsolate("flagged")}
                />
                <KpiCard
                    label="Missing Financials"
                    value={kpis.missingFinancials}
                    accent="medium"
                    subtext="click to isolate"
                    onClick={() => toggleIsolate("missingFinancials")}
                />
                <KpiCard
                    label="Missing Capital Structure"
                    value={kpis.missingCapitalStructure}
                    accent="medium"
                    subtext="click to isolate"
                    onClick={() => toggleIsolate("missingCapitalStructure")}
                />
                <KpiCard
                    label="Missing Both"
                    value={kpis.missingBoth}
                    accent="high"
                    subtext="click to isolate"
                    onClick={() => toggleIsolate("missingBoth")}
                />
            </div>

            {rows.length === 0 ? (
                <EmptyState message="No add-ons match the current filters." />
            ) : (
                <>
                    {blotterRows.length > 0 && (
                        <AddOnTable
                            title="Add-On Coverage"
                            description="Each add-on date in AAA-AddOnDate should have approved Add On financials and Capital Structure records with a Model Date equal to it."
                            rows={blotterRows}
                            onBlotter
                        />
                    )}
                    {offBlotterRows.length > 0 && (
                        <AddOnTable
                            title="Not On Deal Blotter"
                            description="Add-ons for deals with no Deal Blotter record, so their DL team, responsible person and Excluded / Troubled Credit flags are unknown. They are checked the same way and count in the KPIs above."
                            rows={offBlotterRows}
                            onBlotter={false}
                        />
                    )}
                </>
            )}
        </div>
    );
}

/**
 * One add-on coverage table. `onBlotter` rows carry Deal Blotter fields (DL team, responsible
 * person, flags); off-blotter rows have none, so those columns are dropped rather than shown blank.
 */
function AddOnTable({
    title,
    description,
    rows,
    onBlotter,
}: {
    title: string;
    description: string;
    rows: AddOnItem[];
    onBlotter: boolean;
}) {
    return (
        <div className="rounded-sm border border-border bg-card overflow-hidden">
            <div className="px-l py-m border-b border-border">
                <h3 className="text-400 font-semibold">
                    {title} <span className="text-300 font-normal text-muted-foreground">({rows.length})</span>
                </h3>
                <p className="text-200 text-muted-foreground mt-xxs">{description}</p>
            </div>
            <div className="overflow-x-auto">
                {/* Compact type and no wrapping so every row reads on one line; the wrapper scrolls if needed. */}
                <table className="w-full text-200 whitespace-nowrap">
                    <thead>
                        <tr className="border-b border-border text-left text-100 uppercase tracking-wide text-muted-foreground">
                            <th className="px-m py-s font-semibold">Deal</th>
                            {onBlotter && <th className="px-m py-s font-semibold">DL Team</th>}
                            <th className="px-m py-s font-semibold">Deal SRM ID</th>
                            <th className="px-m py-s font-semibold">Funds</th>
                            <th className="px-m py-s font-semibold">Add-On Date</th>
                            <th className="px-m py-s font-semibold text-right">Days Since</th>
                            {onBlotter && <th className="px-m py-s font-semibold">Responsible</th>}
                            <th className="px-m py-s font-semibold">Financials</th>
                            <th className="px-m py-s font-semibold">Capital Structure</th>
                            <th className="px-m py-s font-semibold">Status</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {rows.map((d) => (
                            <tr key={`${d.dealSrmId}|${d.addOnDate}`} className="hover:bg-hover">
                                <td className="px-m py-s font-medium">
                                    <div className="flex items-center gap-xs">
                                        <a
                                            href={cmsUrl(d.deal)}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-primary hover:underline inline-flex items-center gap-xs"
                                        >
                                            {d.deal}
                                            <ExternalLink className="icon-size-100" />
                                        </a>
                                        {d.excluded && (
                                            <Badge size="tag" className="bg-[color:var(--color-sev-high-bg)] text-[color:var(--color-sev-high)]">EXCLUDED</Badge>
                                        )}
                                        {d.troubledCredit && (
                                            <Badge size="tag" className="bg-[color:var(--color-sev-medium-bg)] text-[color:var(--color-sev-medium)]">
                                                TROUBLED CREDIT
                                            </Badge>
                                        )}
                                        {d.swissHeld && <Badge size="tag" className="bg-muted text-muted-foreground">SWISS HELD</Badge>}
                                    </div>
                                </td>
                                {/* Same rule as the DL Europe / DL US filter: the Deal Blotter's EU Invested flag. */}
                                {onBlotter && <td className="px-m py-s">{d.euInvested ? "DL Europe" : "DL US"}</td>}
                                <td className="px-m py-s text-muted-foreground">{d.dealSrmId}</td>
                                <td className="px-m py-s text-muted-foreground">{d.funds || "—"}</td>
                                <td className="px-m py-s">{formatDate(d.addOnDate)}</td>
                                <td className="px-m py-s text-right tabular-nums">{d.daysSince}</td>
                                {onBlotter && <td className="px-m py-s">{d.person}</td>}
                                <td className="px-m py-s">
                                    <PresenceCell present={d.hasFinancials} />
                                </td>
                                <td className="px-m py-s">
                                    <PresenceCell present={d.hasCapitalStructure} />
                                </td>
                                <td className="px-m py-s">
                                    <Badge size="compact" className={STATUS_STYLES[d.status]}>{d.status}</Badge>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
