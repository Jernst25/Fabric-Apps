import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ExternalLink, Mail, Search } from "lucide-react";
import type { QFDealEntry, QFPersonGroup, QuarterOption, QuarterlyResult } from "@/lib/cms/quarterly";
import { cmsUrl } from "@/lib/cms/utils";
import { ExpectedDates } from "./ExpectedDates";
import type { EmailInput } from "@/lib/cms/email";
import { KpiCard } from "./KpiCard";
import { CollapsibleGroup } from "./CollapsibleGroup";
import { GroupList } from "./GroupList";
import { FundPill } from "./FundPill";
import { FilterPill } from "./FilterPill";
import { FilterRibbon } from "./FilterRibbon";
import { EmailModal } from "./EmailModal";
import { EmptyState } from "./DataStates";
import { cn } from "@/lib/utils";

// Same filter set as the Overdue tab, plus Fund (this tab's purpose) and the quarter picker
// in place of the Overdue tab's period picker.
const REGION_FILTERS = ["All", "DL Europe", "DL US"];
const REALIZED_FILTERS = ["All", "Unrealized", "Realized"] as const;
type RealizedFilter = (typeof REALIZED_FILTERS)[number];
const MIN_DAYS_OPTIONS = [0, 15, 30, 50, 60, 90, 120];

type Status = "Not Loaded" | "Not Approved";

interface QueueEntry {
    person: string;
    status: Status;
    deals: QFDealEntry[];
}

/**
 * One deal in a person's list, formatted like the Overdue tab's rows: name, tags and SRM ID.
 * Funds are collapsed behind a toggle on the right and expand into a row underneath.
 */
function DealRow({ deal }: { deal: QFDealEntry }) {
    const [showFunds, setShowFunds] = useState(false);
    const fundCount = deal.funds.length;
    return (
        <div>
            <div className="flex items-center gap-m px-l py-xs pl-[64px] text-100">
                <div className="flex items-center gap-s flex-1 min-w-0">
                    <a
                        href={cmsUrl(deal.deal)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-primary hover:underline inline-flex items-center gap-xs min-w-0 truncate"
                    >
                        {deal.deal}
                        <ExternalLink className="icon-size-100 shrink-0" />
                    </a>
                    {deal.realized && (
                        <span className="text-100 rounded bg-muted px-s py-xxs font-medium whitespace-nowrap">REALIZED</span>
                    )}
                    {deal.excluded && (
                        <span className="text-100 rounded bg-[color:var(--color-sev-high-bg)] text-[color:var(--color-sev-high)] px-s py-xxs font-medium whitespace-nowrap">
                            EXCLUDED
                        </span>
                    )}
                    {deal.troubledCredit && (
                        <span className="text-100 rounded bg-[color:var(--color-sev-medium-bg)] text-[color:var(--color-sev-medium)] px-s py-xxs font-medium whitespace-nowrap">
                            TROUBLED CREDIT
                        </span>
                    )}
                    {deal.swissHeld && (
                        <span className="text-100 rounded bg-muted text-muted-foreground px-s py-xxs font-medium whitespace-nowrap">
                            SWISS HELD
                        </span>
                    )}
                    {deal.comment && (
                        <span
                            title={deal.comment}
                            aria-label={`Blotter comment: ${deal.comment}`}
                            className="icon-size-100 rounded-full bg-accent shrink-0 cursor-help"
                        />
                    )}
                    <span className="text-100 text-muted-foreground whitespace-nowrap">{deal.dealSrmId}</span>
                        <ExpectedDates first={deal.firstExpectedFinancialsDate} last={deal.lastExpectedFinancialsDate} />
                </div>
                {fundCount > 0 ? (
                    <button
                        onClick={() => setShowFunds((v) => !v)}
                        aria-expanded={showFunds}
                        aria-label={`${showFunds ? "Hide" : "Show"} funds for ${deal.deal}`}
                        className="inline-flex items-center gap-xs rounded-sm px-s py-xxs text-100 font-medium text-muted-foreground hover:bg-secondary shrink-0"
                    >
                        {fundCount} fund{fundCount === 1 ? "" : "s"}
                        <ChevronDown className={cn("icon-size-100 transition-transform", showFunds && "rotate-180")} />
                    </button>
                ) : (
                    <span className="text-100 text-muted-foreground shrink-0">No funded positions</span>
                )}
            </div>
            {showFunds && (
                <div className="flex gap-xs flex-wrap px-l pb-s pl-[64px]">
                    {deal.funds.map((f) => (
                        <FundPill key={f} fund={f} />
                    ))}
                </div>
            )}
        </div>
    );
}

function Section({
    title,
    dotColor,
    groups,
    onEmail,
}: {
    title: string;
    dotColor: string;
    groups: QFPersonGroup[];
    onEmail: (person: string, deals: QFDealEntry[]) => void;
}) {
    if (groups.length === 0) return null;
    const dealCount = groups.reduce((s, g) => s + g.deals.length, 0);
    return (
        <GroupList title={title} dotColor={dotColor} badge={`${groups.length} people · ${dealCount} deals`}>
            {groups.map((g) => (
                <CollapsibleGroup
                    key={g.person}
                    person={g.person}
                    subtitle={`${g.deals.length} deal${g.deals.length === 1 ? "" : "s"} outstanding`}
                    onEmail={() => onEmail(g.person, g.deals)}
                    defaultOpen
                >
                    {g.deals.map((d) => (
                        <DealRow key={d.dealSrmId} deal={d} />
                    ))}
                </CollapsibleGroup>
            ))}
        </GroupList>
    );
}

export function QuarterlyTab({
    data,
    quarterOptions,
    quarter,
    setQuarter,
}: {
    data: QuarterlyResult;
    quarterOptions: QuarterOption[];
    quarter: QuarterOption;
    setQuarter: (q: QuarterOption) => void;
}) {
    const [regionFilter, setRegionFilter] = useState("All");
    const [realizedFilter, setRealizedFilter] = useState<RealizedFilter>("All");
    const [criticalOnly, setCriticalOnly] = useState(false);
    const [troubledOnly, setTroubledOnly] = useState(false);
    const [excludedOnly, setExcludedOnly] = useState(false);
    const [swissOnly, setSwissOnly] = useState(false);
    const [minDays, setMinDays] = useState(0);
    const [fundFilter, setFundFilter] = useState("All");
    const [search, setSearch] = useState("");
    const [isolate, setIsolate] = useState<"none" | "notLoaded" | "notApproved">("none");
    const [emailInput, setEmailInput] = useState<EmailInput | null>(null);
    const [queue, setQueue] = useState<{ items: QueueEntry[]; index: number } | null>(null);

    // One predicate for every deal-level filter, applied to the quarter's whole population
    // (KPIs, % complete) and to the Not Loaded / Not Approved groups alike.
    const matches = useMemo(
        () => (person: string, d: QFDealEntry) => {
            if (regionFilter === "DL Europe" && !d.euInvested) return false;
            if (regionFilter === "DL US" && d.euInvested) return false;
            if (realizedFilter === "Unrealized" && d.realized) return false;
            if (realizedFilter === "Realized" && !d.realized) return false;
            if (criticalOnly && d.days < 120) return false;
            // Troubled Credit and Excluded deals are both included by default — either pill excludes them when on.
            if (troubledOnly && d.troubledCredit) return false;
            if (excludedOnly && d.excluded) return false;
            if (swissOnly && !d.swissHeld) return false;
            if (d.days < minDays) return false;
            if (fundFilter !== "All" && !d.funds.includes(fundFilter)) return false;
            if (search) {
                const q = search.toLowerCase();
                if (!d.deal.toLowerCase().includes(q) && !person.toLowerCase().includes(q)) return false;
            }
            return true;
        },
        [regionFilter, realizedFilter, criticalOnly, troubledOnly, excludedOnly, swissOnly, minDays, fundFilter, search],
    );

    const filterGroups = (groups: QFPersonGroup[]) =>
        groups.map((g) => ({ ...g, deals: g.deals.filter((d) => matches(g.person, d)) })).filter((g) => g.deals.length > 0);

    const notLoaded = useMemo(
        () => (isolate === "notApproved" ? [] : filterGroups(data.notLoaded)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [data, matches, isolate],
    );
    const notApproved = useMemo(
        () => (isolate === "notLoaded" ? [] : filterGroups(data.notApproved)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [data, matches, isolate],
    );

    // "Deals in Quarter" and "% Complete" follow every filter except the KPI isolate toggle, which only
    // narrows the two lists below rather than the quarter's population.
    const filteredDeals = useMemo(() => data.deals.filter((d) => matches(d.person, d)), [data, matches]);
    const dealsInQuarter = filteredDeals.length;
    const approvedShown = filteredDeals.filter((d) => d.status === "Approved").length;

    const notLoadedCount = notLoaded.reduce((s, g) => s + g.deals.length, 0);
    const notApprovedCount = notApproved.reduce((s, g) => s + g.deals.length, 0);
    const dealsShown = notLoadedCount + notApprovedCount;
    // Distinct funds holding at least one deal listed below (Not Loaded or Not Approved), so it follows
    // every filter and the KPI isolate toggle, the same as the two counts beside it.
    const fundsAffected = new Set([...notLoaded, ...notApproved].flatMap((g) => g.deals.flatMap((d) => d.funds))).size;

    const alertsShown = [...notLoaded, ...notApproved].flatMap((g) =>
        g.deals.filter((d) => d.comment).map((d) => ({ deal: d.deal, person: g.person, comment: d.comment! })),
    );


    function openEmail(person: string, status: Status, deals: QFDealEntry[]) {
        setEmailInput({
            person,
            status,
            quarterLabel: quarter.label,
            deals: deals.map((d) => ({ deal: d.deal, detail: status })),
        });
    }

    function startBulkFollowUps() {
        const items: QueueEntry[] = [
            ...notLoaded.map((g) => ({ person: g.person, status: "Not Loaded" as const, deals: g.deals })),
            ...notApproved.map((g) => ({ person: g.person, status: "Not Approved" as const, deals: g.deals })),
        ];
        if (items.length === 0) return;
        setQueue({ items, index: 0 });
        openEmail(items[0].person, items[0].status, items[0].deals);
    }

    function advanceQueue() {
        if (!queue) return;
        const nextIndex = queue.index + 1;
        if (nextIndex >= queue.items.length) {
            setQueue(null);
            setEmailInput(null);
            return;
        }
        setQueue({ ...queue, index: nextIndex });
        const next = queue.items[nextIndex];
        openEmail(next.person, next.status, next.deals);
    }

    return (
        <div className="space-y-l">
            <FilterRibbon>
                <select
                    value={quarter.end}
                    onChange={(e) => setQuarter(quarterOptions.find((q) => q.end === e.target.value) ?? quarterOptions[0])}
                    aria-label="Quarter"
                    className="rounded-sm border border-input bg-card px-m py-xs text-200 font-semibold"
                >
                    {quarterOptions.map((q) => (
                        <option key={q.end} value={q.end}>{q.label}</option>
                    ))}
                </select>
                <span className="w-px self-stretch bg-border" aria-hidden="true" />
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
                <FilterPill active={criticalOnly} onClick={() => setCriticalOnly((c) => !c)}>Critical ≥120d</FilterPill>
                <FilterPill active={troubledOnly} onClick={() => setTroubledOnly((v) => !v)}>Troubled Credit</FilterPill>
                <FilterPill active={excludedOnly} onClick={() => setExcludedOnly((v) => !v)}>Excluded</FilterPill>
                <FilterPill active={swissOnly} onClick={() => setSwissOnly((v) => !v)}>Swiss Held</FilterPill>
                <select
                    value={minDays}
                    onChange={(e) => setMinDays(Number(e.target.value))}
                    aria-label="Minimum days"
                    className="rounded-sm border border-input bg-card px-m py-xs text-200"
                >
                    {MIN_DAYS_OPTIONS.map((d) => (
                        <option key={d} value={d}>{d === 0 ? "Any days" : `≥ ${d} days`}</option>
                    ))}
                </select>
                <select
                    value={fundFilter}
                    onChange={(e) => setFundFilter(e.target.value)}
                    aria-label="Fund"
                    className="rounded-sm border border-input bg-card px-m py-xs text-200"
                >
                    <option value="All">All Funds</option>
                    {data.funds.map((f) => (
                        <option key={f} value={f}>{f}</option>
                    ))}
                </select>
                <button
                    onClick={startBulkFollowUps}
                    className="inline-flex items-center gap-xs rounded-sm bg-primary text-primary-foreground px-m py-xs text-200 font-semibold hover:opacity-90"
                >
                    <Mail className="icon-size-100" /> Bulk follow-ups
                </button>
                <div className="ml-auto flex items-center gap-m">
                    <div className="relative">
                        <Search className="icon-size-100 absolute left-s top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search person or deal…"
                            className="rounded-sm border border-input bg-card pl-[28px] pr-m py-xs text-200 min-w-[220px]"
                        />
                    </div>
                    <span className="text-200 text-muted-foreground whitespace-nowrap">{dealsShown} deals shown</span>
                </div>
            </FilterRibbon>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-m">
                <KpiCard label="Deals in Quarter" value={dealsInQuarter} subtext={`${approvedShown} approved`} />
                <KpiCard
                    label="Not Loaded"
                    value={notLoadedCount}
                    accent="medium"
                    subtext="click to isolate"
                    onClick={() => setIsolate((v) => (v === "notLoaded" ? "none" : "notLoaded"))}
                />
                <KpiCard
                    label="Not Approved"
                    value={notApprovedCount}
                    accent="high"
                    subtext="click to isolate"
                    onClick={() => setIsolate((v) => (v === "notApproved" ? "none" : "notApproved"))}
                />
                <KpiCard label="Funds Affected" value={fundsAffected} subtext={`with a ${quarter.label} statement outstanding`} />
            </div>

            {alertsShown.length > 0 && (
                <div className="rounded-sm border border-[color:var(--color-alert)]/30 bg-[color:var(--color-alert-bg)] px-m py-xs space-y-xxs">
                    <div className="flex items-center gap-xs font-semibold text-100 text-[color:var(--color-alert)]">
                        <AlertTriangle className="icon-size-100" />
                        Hold emails — {alertsShown.length} deal{alertsShown.length === 1 ? "" : "s"} with active blotter comments
                    </div>
                    <ul className="text-100 space-y-xxs">
                        {alertsShown.map((a, i) => (
                            <li key={i}>
                                <span className="font-medium">{a.deal}</span> ({a.person}): {a.comment}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {notLoaded.length === 0 && notApproved.length === 0 ? (
                <EmptyState message="No deals match the current filters." />
            ) : (
                <>
                    <Section
                        title="Not Loaded — statements missing from CMS"
                        dotColor="var(--color-status-not-loaded)"
                        groups={notLoaded}
                        onEmail={(person, deals) => openEmail(person, "Not Loaded", deals)}
                    />
                    <Section
                        title="Not Approved — awaiting approval"
                        dotColor="var(--color-status-not-approved)"
                        groups={notApproved}
                        onEmail={(person, deals) => openEmail(person, "Not Approved", deals)}
                    />
                </>
            )}

            {emailInput && (
                <EmailModal
                    input={emailInput}
                    onClose={() => {
                        setEmailInput(null);
                        setQueue(null);
                    }}
                    queueIndex={queue?.index}
                    queueTotal={queue?.items.length}
                    onNext={queue ? advanceQueue : undefined}
                />
            )}
        </div>
    );
}
