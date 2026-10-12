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

function Badge({ className, children }: { className: string; children: string }) {
    return <span className={cn("text-200 rounded px-s py-xxs font-medium whitespace-nowrap", className)}>{children}</span>;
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
                <div className="rounded-sm border border-border bg-card overflow-hidden">
                    <div className="px-l py-m border-b border-border">
                        <h3 className="text-400 font-semibold">Add-On Coverage</h3>
                        <p className="text-200 text-muted-foreground mt-xxs">
                            Each add-on date in AAA-AddOnDate should have Add On financials and Capital Structure records
                            with a Model Date equal to it. Approval state does not matter.
                        </p>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-300">
                            <thead>
                                <tr className="border-b border-border text-left text-200 uppercase tracking-wide text-muted-foreground">
                                    <th className="px-l py-s font-semibold">Deal</th>
                                    <th className="px-l py-s font-semibold">Deal SRM ID</th>
                                    <th className="px-l py-s font-semibold">Funds</th>
                                    <th className="px-l py-s font-semibold">Add-On Date</th>
                                    <th className="px-l py-s font-semibold text-right">Days Since</th>
                                    <th className="px-l py-s font-semibold">Responsible</th>
                                    <th className="px-l py-s font-semibold">Financials</th>
                                    <th className="px-l py-s font-semibold">Capital Structure</th>
                                    <th className="px-l py-s font-semibold">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {rows.map((d) => (
                                    <tr key={`${d.dealSrmId}|${d.addOnDate}`} className="hover:bg-hover">
                                        <td className="px-l py-s font-medium">
                                            <div className="flex items-center gap-s flex-wrap">
                                                <a
                                                    href={cmsUrl(d.deal)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="text-primary hover:underline inline-flex items-center gap-xs"
                                                >
                                                    {d.deal}
                                                    <ExternalLink className="icon-size-100" />
                                                </a>
                                                {!d.inBlotter && <Badge className="bg-muted text-muted-foreground">NOT ON BLOTTER</Badge>}
                                                {d.excluded && (
                                                    <Badge className="bg-[color:var(--color-sev-high-bg)] text-[color:var(--color-sev-high)]">EXCLUDED</Badge>
                                                )}
                                                {d.troubledCredit && (
                                                    <Badge className="bg-[color:var(--color-sev-medium-bg)] text-[color:var(--color-sev-medium)]">
                                                        TROUBLED CREDIT
                                                    </Badge>
                                                )}
                                                {d.swissHeld && <Badge className="bg-muted text-muted-foreground">SWISS HELD</Badge>}
                                            </div>
                                        </td>
                                        <td className="px-l py-s text-muted-foreground whitespace-nowrap">{d.dealSrmId}</td>
                                        <td className="px-l py-s text-muted-foreground">{d.funds || "—"}</td>
                                        <td className="px-l py-s whitespace-nowrap">{formatDate(d.addOnDate)}</td>
                                        <td className="px-l py-s text-right tabular-nums">{d.daysSince}</td>
                                        <td className="px-l py-s">{d.person}</td>
                                        <td className="px-l py-s whitespace-nowrap">
                                            <PresenceCell present={d.hasFinancials} />
                                        </td>
                                        <td className="px-l py-s whitespace-nowrap">
                                            <PresenceCell present={d.hasCapitalStructure} />
                                        </td>
                                        <td className="px-l py-s">
                                            <Badge className={STATUS_STYLES[d.status]}>{d.status}</Badge>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
