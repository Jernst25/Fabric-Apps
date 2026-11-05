import { asString, truthy } from "@/lib/dax";
import { buildSwissHeldSet, lastInTeam } from "./utils";
import { daysBetween, parseISODate, toISODate, todayUTC } from "./period-math";

/**
 * Add-on monitoring: every add-on date recorded for a deal in AAA-AddOnDate is
 * expected to have both Financials and CapitalStructure records whose ModelDate
 * equals that add-on date. Only approved "Add On" financials from
 * vw_financials_ApprovedUnapproved count (matched to the deal by EntityId via
 * DealBlotter); CapitalStructure has no add-on event type, so any of its records
 * counts. The matching itself happens in
 * queries/addons/addon-coverage.dax — this module only grades and decorates it.
 */

export type AddOnStatus = "Missing Both" | "Missing Financials" | "Missing Capital Structure" | "Complete";

export interface AddOnItem {
    dealSrmId: string;
    deal: string;
    fullCode: string;
    addOnDate: string;
    daysSince: number;
    funds: string;
    person: string;
    hasFinancials: boolean;
    hasCapitalStructure: boolean;
    status: AddOnStatus;
    /** False when the deal isn't on the Deal Blotter, so name/team/flags are unavailable. */
    inBlotter: boolean;
    realizedStatus: string;
    euInvested: boolean;
    excluded: boolean;
    troubledCredit: boolean;
    swissHeld: boolean;
}

export interface AddOnsResult {
    items: AddOnItem[];
}

interface BlotterInfo {
    name: string;
    person: string;
    realizedStatus: string;
    euInvested: boolean;
    excluded: boolean;
    troubledCredit: boolean;
}

/** Reads the overdue roster query's rows (queries/overdue/roster.dax) for the per-deal fields this tab displays. */
function parseBlotter(rows: Record<string, unknown>[]): Map<string, BlotterInfo> {
    const m = new Map<string, BlotterInfo>();
    for (const r of rows) {
        const id = asString(r.DealSrmId);
        if (!id || m.has(id)) continue;
        const professionals = [1, 2, 3, 4, 5, 6]
            .map((n) => asString(r[`DealProfessional${n}`]).trim())
            .filter((v) => v.length > 0);
        m.set(id, {
            name: asString(r.EntityName),
            // Same responsible-person rule as the Overdue tab's Not Loaded bucket.
            person: professionals[professionals.length - 1] || lastInTeam(asString(r.DealTeam)) || "(Unassigned)",
            realizedStatus: asString(r.RealizedUnrealizedStatus),
            euInvested: truthy(r.EUInvested),
            excluded: truthy(r.ExcludeFromReporting),
            troubledCredit: truthy(r.TroubledCredit),
        });
    }
    return m;
}

function statusOf(hasFinancials: boolean, hasCapitalStructure: boolean): AddOnStatus {
    if (!hasFinancials && !hasCapitalStructure) return "Missing Both";
    if (!hasFinancials) return "Missing Financials";
    if (!hasCapitalStructure) return "Missing Capital Structure";
    return "Complete";
}

export function buildAddOns(
    rawCoverage: Record<string, unknown>[],
    rawRoster: Record<string, unknown>[],
    rawPosition: Record<string, unknown>[],
): AddOnsResult {
    const today = todayUTC();
    const blotter = parseBlotter(rawRoster);
    const swissHeld = buildSwissHeldSet(rawPosition);

    const items: AddOnItem[] = [];
    for (const r of rawCoverage) {
        const dealSrmId = asString(r.DealSrmId);
        const date = parseISODate(asString(r.AddOnDate));
        if (!dealSrmId || !date) continue;
        const fullCode = asString(r.InvestmentDealFullCode);
        const info = blotter.get(dealSrmId);
        const hasFinancials = truthy(r.HasFinancials);
        const hasCapitalStructure = truthy(r.HasCapitalStructure);
        items.push({
            dealSrmId,
            deal: info?.name || fullCode || dealSrmId,
            fullCode,
            addOnDate: toISODate(date),
            daysSince: Math.max(0, daysBetween(today, date)),
            funds: asString(r.Funds),
            person: info?.person ?? "(Not on Deal Blotter)",
            hasFinancials,
            hasCapitalStructure,
            status: statusOf(hasFinancials, hasCapitalStructure),
            inBlotter: Boolean(info),
            realizedStatus: info?.realizedStatus ?? "",
            euInvested: info?.euInvested ?? false,
            excluded: info?.excluded ?? false,
            troubledCredit: info?.troubledCredit ?? false,
            swissHeld: swissHeld.has(dealSrmId),
        });
    }
    // Most recent add-ons first; ties broken by deal name for a stable order.
    items.sort((a, b) => b.addOnDate.localeCompare(a.addOnDate) || a.deal.localeCompare(b.deal));
    return { items };
}
