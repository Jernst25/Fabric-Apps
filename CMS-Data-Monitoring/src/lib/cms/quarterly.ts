import { asString } from "@/lib/dax";
import { buildPeriodStatus, type PeriodStatus } from "./overdue";
import { periodEndAtOrBefore, stepPeriod, toISODate, todayUTC } from "./period-math";

/**
 * Financials Status by Fund: every deal's status for one quarter-end, computed by
 * the Overdue tab's engine (buildPeriodStatus) with the grace period switched off.
 * This module only picks the selectable quarters and decorates deals with funds.
 */

export interface QuarterOption {
    /** Quarter-end date, ISO (e.g. "2026-09-30"). */
    end: string;
    /** Display label (e.g. "Q3 2026"). */
    label: string;
}

/**
 * How many quarter-ends are selectable. Four keeps every option inside the Overdue
 * tab's 12-period lookback for monthly-reporting deals (12 months), so a monthly
 * deal is never dropped from an older quarter purely because it fell outside the
 * lookback. Quarterly deals' lookback (12 quarters) covers these easily.
 */
const SELECTABLE_QUARTERS = 4;

/** The most recent quarter-ends strictly before `today`, newest first. Rolls forward automatically. */
export function recentQuarterEnds(today: Date = todayUTC(), count: number = SELECTABLE_QUARTERS): QuarterOption[] {
    // The quarter-end on or before yesterday: a quarter ending today hasn't finished being reported.
    let q = periodEndAtOrBefore(new Date(today.getTime() - 86_400_000), "Quarterly");
    const out: QuarterOption[] = [];
    for (let i = 0; i < count; i++) {
        out.push({ end: toISODate(q), label: `Q${Math.floor(q.getUTCMonth() / 3) + 1} ${q.getUTCFullYear()}` });
        q = stepPeriod(q, "Quarterly", -1);
    }
    return out;
}

export const F2P: Record<string, string> = {
    "ABF SMA": "ABF", "BCSSS": "BCSSS", "CEPB": "CEPB", "DLF": "DLF", "DLF Offs": "DLF Offs",
    "DLOFF20": "DLOFF20", "DLON20": "DLON20", "FSBA": "FSBA", "GCOF": "GCOF", "HELI2025": "HELI2025",
    "HSBC": "HSBC", "HTAMMEU": "HTAMMEU", "HTAMMUS": "HTAMMUS", "MPS": "MPS", "SSGCC": "SSGCC",
    "WHF STRS": "STRS JV", "SwHYS A": "Swiss On", "SwHYS B": "Swiss On", "SwHYSOFF": "SwissOff",
    "TMRS": "TMRS", "TCRS": "TriStar", "VRS SMA": "VRS SMA", "WHF Inc.": "WHF Inc.",
    "WHMM": "WHMM", "WHMMC": "WHMMC", "WHMMFH": "WHMMFINH", "WHMMK": "WHMMK", "WHMML": "WHMML",
    "WHMMTA": "WHMMT", "WHMMTB": "WHMMT", "WHMMU": "WHMMU",
    "WHPL2024": "WHPL OFF", "WHPL2025": "WHPL OFF", "WHPL2026": "WHPL OFF", "WHPL2027": "WHPL OFF",
    "WHPL2028": "WHPL OFF", "WHPL2029": "WHPL OFF", "WHPL2030": "WHPL OFF",
    "WHPL25H1": "WHPL OFF", "WHPL26H1": "WHPL OFF", "WHPL27H1": "WHPL OFF",
    "WHPL28H1": "WHPL OFF", "WHPL29H1": "WHPL OFF",
    "WPLC2224": "WHPL OFF", "WPLC2225": "WHPL OFF", "WPLC2226": "WHPL OFF", "WPLC2227": "WHPL OFF",
    "WPLC2228": "WHPL OFF", "WPLC2229": "WHPL OFF", "WPLC2230": "WHPL OFF",
    "WHPL": "WHPLON", "WHPLH1": "WHPLON", "WPLC22ON": "WHPLON",
    "TERRA": "WHPLTERA", "TERRAC": "WHPLTERA", "WHPLUBS": "WHPLUBS",
    "4MBL": "WHTAXBLK", "ASBL": "WHTAXBLK", "BlueWave": "WHTAXBLK", "HMFH": "WHTAXBLK",
    "NEXTK": "WHTAXBLK", "QEBL": "WHTAXBLK", "WEST": "WHTAXBLK",
    "WHYOS": "WHYOS", "WHYOSCO": "WHYOSCO", "PARTS": "PARTS",
};

export const FCLR: Record<string, [string, string]> = {
    "WHPLON": ["#EFF6FF", "#1D4ED8"], "WHPL OFF": ["#DBEAFE", "#1E40AF"],
    "WHPLUBS": ["#E0E7FF", "#3730A3"], "WHPLTERA": ["#EDE9FE", "#5B21B6"],
    "WHMM": ["#F0FDF4", "#166534"], "WHMML": ["#DCFCE7", "#15803D"],
    "WHMMU": ["#D1FAE5", "#065F46"], "WHMMT": ["#ECFDF5", "#047857"],
    "Swiss On": ["#FFF7ED", "#9A3412"], "SwissOff": ["#FFEDD5", "#7C2D12"],
    "TMRS": ["#FEF2F2", "#991B1B"], "TriStar": ["#FEF2F2", "#7F1D1D"],
    "SSGCC": ["#FAF5FF", "#6B21A8"], "STRS JV": ["#FDF4FF", "#701A75"],
    "WHF Inc.": ["#F1F5F9", "#334155"], "WHTAXBLK": ["#F9FAFB", "#6B7280"],
};


export interface QFDealEntry {
    dealSrmId: string;
    deal: string;
    funds: string[];
    realized: boolean;
    firstExpectedFinancialsDate: string | null;
    lastExpectedFinancialsDate: string | null;
    /** Days since the quarter ended. */
    days: number;
    comment: string | null;
    excluded: boolean;
    troubledCredit: boolean;
    euInvested: boolean;
    swissHeld: boolean;
}

export interface QFDealView extends QFDealEntry {
    status: PeriodStatus;
    person: string;
}

export interface QFPersonGroup {
    person: string;
    deals: QFDealEntry[];
}

export interface QuarterlyResult {
    quarter: QuarterOption;
    /** Every deal expected to report for the quarter, whatever its status. */
    deals: QFDealView[];
    notLoaded: QFPersonGroup[];
    notApproved: QFPersonGroup[];
    /** Fund display names held by at least one deal in the quarter, for the fund filter. */
    funds: string[];
}

/** DealSrmId -> fund display names, from funded positions (same Position Table query the Swiss Held flag uses). */
function buildPosMap(rawPosition: Record<string, unknown>[]): Map<string, string[]> {
    const m = new Map<string, string[]>();
    for (const r of rawPosition) {
        const srmId = asString(r["Investment Deal SRM ID"]);
        const fund = asString(r.Fund);
        if (!srmId || !fund) continue;
        const display = F2P[fund] ?? fund;
        if (!m.has(srmId)) m.set(srmId, []);
        const list = m.get(srmId)!;
        if (!list.includes(display)) list.push(display);
    }
    return m;
}

function groupByPerson(deals: QFDealView[], status: PeriodStatus): QFPersonGroup[] {
    const byPerson = new Map<string, QFDealEntry[]>();
    for (const d of deals) {
        if (d.status !== status) continue;
        if (!byPerson.has(d.person)) byPerson.set(d.person, []);
        byPerson.get(d.person)!.push({
            dealSrmId: d.dealSrmId,
            deal: d.deal,
            funds: d.funds,
            realized: d.realized,
            firstExpectedFinancialsDate: d.firstExpectedFinancialsDate,
            lastExpectedFinancialsDate: d.lastExpectedFinancialsDate,
            days: d.days,
            comment: d.comment,
            excluded: d.excluded,
            troubledCredit: d.troubledCredit,
            euInvested: d.euInvested,
            swissHeld: d.swissHeld,
        });
    }
    return [...byPerson.entries()]
        .map(([person, ds]) => ({ person, deals: ds.sort((a, b) => a.deal.localeCompare(b.deal)) }))
        .sort((a, b) => b.deals.length - a.deals.length || a.person.localeCompare(b.person));
}

export function buildQuarterly(
    quarter: QuarterOption,
    rawRoster: Record<string, unknown>[],
    rawFinPeriods: Record<string, unknown>[],
    rawLatestApprover: Record<string, unknown>[],
    rawUnapproved: Record<string, unknown>[],
    rawPosition: Record<string, unknown>[],
): QuarterlyResult {
    const posMap = buildPosMap(rawPosition);
    const deals: QFDealView[] = buildPeriodStatus(
        quarter.end, rawRoster, rawFinPeriods, rawLatestApprover, rawUnapproved, rawPosition,
    ).map((d) => ({
        dealSrmId: d.dealSrmId,
        deal: d.deal,
        funds: posMap.get(d.dealSrmId) ?? [],
        realized: d.realized,
        firstExpectedFinancialsDate: d.firstExpectedFinancialsDate,
        lastExpectedFinancialsDate: d.lastExpectedFinancialsDate,
        days: d.days,
        comment: d.comment,
        excluded: d.excluded,
        troubledCredit: d.troubledCredit,
        euInvested: d.euInvested,
        swissHeld: d.swissHeld,
        status: d.status,
        person: d.person,
    }));
    deals.sort((a, b) => a.deal.localeCompare(b.deal));

    return {
        quarter,
        deals,
        notLoaded: groupByPerson(deals, "Not Loaded"),
        notApproved: groupByPerson(deals, "Not Approved"),
        funds: [...new Set(deals.flatMap((d) => d.funds))].sort(),
    };
}
