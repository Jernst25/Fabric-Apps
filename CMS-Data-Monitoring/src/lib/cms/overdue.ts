import { asNumber, asString, truthy } from "@/lib/dax";
import { buildSwissHeldSet, isIgnoredEvent, lastInTeam, splitCamel } from "./utils";
import {
    addDays,
    daysBetween,
    enumeratePeriods,
    enumeratePeriodsBackward,
    maxDate,
    minDate,
    parseISODate,
    periodEndAtOrBefore,
    periodEndOf,
    stepPeriod,
    toISODate,
    todayUTC,
    type Cadence,
} from "./period-math";

const DEFAULT_MONTHLY_DELAY_DAYS = 30;
const DEFAULT_QUARTERLY_DELAY_DAYS = 45;
/** Grace period added on top of a deal's delay days before a period counts as overdue. */
const OVERDUE_BUFFER_DAYS = 15;

const LOOKBACK = 12;
/**
 * A deal with no filings at all is only worth reviewing once it has had a
 * reasonable window to report after closing. Deals inside this window are
 * brand new, not delinquent, so they are held back from the No Financials
 * table entirely. Calendar days, measured from the deal's At Close date.
 */
const NO_FINANCIALS_GRACE_DAYS = 5;
/**
 * "At Exit" is a deal's final filing and satisfies its period exactly like a
 * "Periodic" one. Without it, a realized deal's LastExpectedFinancialsDate
 * caps the window at the exit period (correctly), and then that period's only
 * filing goes unrecognised — reporting a loaded, approved statement as
 * missing. Add-on events are excluded everywhere; see isIgnoredEvent.
 *
 * It belongs in NOT_APPROVED_EVENTS for the same reason: counting as coverage
 * without being approval-checked would let an unapproved exit filing suppress
 * its Not Loaded flag while never surfacing as Not Approved, leaving it
 * invisible in both buckets. It is deliberately NOT in AT_CLOSE_EVENTS, which
 * also anchors the expected-period window — anchoring on an exit date would
 * start the window at the end of the deal's life.
 *
 * "Legacy At Close" is dropped entirely at parse time (see isIgnoredEvent), so
 * it neither anchors the window nor stands in as coverage. The only deal
 * carrying one also has a real "At Close" at the same date, so the anchor is
 * unaffected; a deal whose *only* closing row were Legacy would instead anchor
 * on its earliest loaded period.
 */
const PERIODIC_EVENTS = new Set(["Periodic", "At Exit"]);
const AT_CLOSE_EVENTS = new Set(["At Close"]);
const NOT_APPROVED_EVENTS = new Set(["Periodic", "At Exit", "At Close"]);

export interface OverduePeriodItem {
    period: string;
    days: number;
}

export interface DealEntry {
    dealSrmId: string;
    deal: string;
    realized: boolean;
    /** ISO date (YYYY-MM-DD) from the Deal Blotter, or null when unset. */
    firstExpectedFinancialsDate: string | null;
    /** ISO date (YYYY-MM-DD) from the Deal Blotter, or null when unset. */
    lastExpectedFinancialsDate: string | null;
    comment: string | null;
    euInvested: boolean;
    excluded: boolean;
    troubledCredit: boolean;
    swissHeld: boolean;
    periods: OverduePeriodItem[];
    maxDays: number;
}

export interface PersonGroup {
    person: string;
    deals: DealEntry[];
    maxDays: number;
    periodCount: number;
}

/**
 * Every Unrealized deal must carry an approved At Close statement. "Missing" means
 * no At Close row at all; "Pending Approval" means one is loaded but unapproved,
 * which is also how a reloaded At Close (approval reset) shows up.
 */
export type AtCloseStatus = "Missing" | "Pending Approval";

export interface NoFinancialsDeal {
    dealSrmId: string;
    deal: string;
    person: string;
    atCloseDate: string | null;
    atCloseStatus: AtCloseStatus;
    comment: string | null;
    excluded: boolean;
    troubledCredit: boolean;
    swissHeld: boolean;
}

/**
 * An active deal that has closed but whose first expected statement is not yet due:
 * between its At Close date and First Expected Financials Date + grace. These are
 * not late, they simply have not started reporting yet.
 */
export interface PreReportingDeal {
    dealSrmId: string;
    deal: string;
    person: string;
    atCloseDate: string | null;
    firstExpectedFinancialsDate: string;
    cadence: Cadence;
    /** True when the deal has no filings to read a cadence from, so Quarterly is assumed. */
    cadenceAssumed: boolean;
    /** Delay days applied, including the 15-day buffer. */
    graceDays: number;
    /** ISO date the first statement becomes overdue. */
    dueDate: string;
    daysUntilDue: number;
    comment: string | null;
    excluded: boolean;
    troubledCredit: boolean;
    swissHeld: boolean;
}

export interface StatusRow {
    deal: string;
    periods: string;
    loadingStatus: "Not Loaded" | "Not Approved" | "No Financials";
    responsible: string;
    realizedStatus: string;
    excluded: boolean;
    troubledCredit: boolean;
    swissHeld: boolean;
}

export interface OverdueAlert {
    deal: string;
    person: string;
    comment: string;
}

export interface OverdueResult {
    notLoaded: PersonGroup[];
    notApproved: PersonGroup[];
    noFinancials: NoFinancialsDeal[];
    preReporting: PreReportingDeal[];
    statusRows: StatusRow[];
    alerts: OverdueAlert[];
    totalDealsOverdue: number;
    notLoadedPeriods: number;
    notApprovedPeriods: number;
    maxDaysOverdue: number;
}

interface RosterRow {
    dealSrmId: string;
    entityId: string;
    entityName: string;
    realizedStatus: string;
    exclude: boolean;
    atCloseDate: string | null;
    firstExpectedFinancialsDate: string | null;
    lastExpectedFinancialsDate: string | null;
    monthlyDelayDays: number;
    quarterlyDelayDays: number;
    yearlyDelayDays: number;
    professionals: string[];
    dealTeam: string;
    comment: string | null;
    euInvested: boolean;
    troubledCredit: boolean;
}

/** A loaded-financials period row from vw_financials_ApprovedUnapproved, keyed by EntityId (this view carries no DealSrmId). */
interface PeriodRow {
    entityId: string;
    event: string;
    periodType: string;
    asOfDate: string;
}

interface ResolvedPeriodRow extends PeriodRow {
    dealSrmId: string;
}

function parseRoster(rows: Record<string, unknown>[]): RosterRow[] {
    return rows.map((r) => ({
        dealSrmId: asString(r.DealSrmId),
        entityId: asString(r.EntityId),
        entityName: asString(r.EntityName),
        realizedStatus: asString(r.RealizedUnrealizedStatus),
        exclude: truthy(r.ExcludeFromReporting),
        atCloseDate: asString(r.AtCloseDate) || null,
        firstExpectedFinancialsDate: asString(r.FirstExpectedFinancialsDate) || null,
        lastExpectedFinancialsDate: asString(r.LastExpectedFinancialsDate) || null,
        monthlyDelayDays: asNumber(r.MonthlyDelayDays) ?? 0,
        quarterlyDelayDays: asNumber(r.QuarterlyDelayDays) ?? 0,
        yearlyDelayDays: asNumber(r.YearlyDelayDays) ?? 0,
        professionals: [1, 2, 3, 4, 5, 6]
            .map((n) => asString(r[`DealProfessional${n}`]))
            .filter((v) => v.trim().length > 0),
        dealTeam: asString(r.DealTeam),
        comment: asString(r.Comment) || null,
        euInvested: truthy(r.EUInvested),
        troubledCredit: truthy(r.TroubledCredit),
    }));
}

/**
 * A deal with no filings is only surfaced once NO_FINANCIALS_GRACE_DAYS have
 * elapsed since it closed; before that it is simply too new to have reported.
 * A deal with no At Close date on record has no grace period to measure, so it
 * is surfaced rather than hidden — an unknown close date should not silently
 * remove a deal from the review list.
 */
function pastNoFinancialsGrace(d: RosterRow, today: Date): boolean {
    const atClose = parseISODate(d.atCloseDate);
    if (!atClose) return true;
    return daysBetween(today, atClose) >= NO_FINANCIALS_GRACE_DAYS;
}

/**
 * ExcludeFromReporting no longer disqualifies a deal — excluded deals are
 * still reconciled and shown, just flagged with an "Excluded" badge in the
 * UI, per the requirement to surface them rather than silently drop them.
 */
function isReportable(d: RosterRow): boolean {
    if (d.realizedStatus === "Unrealized") return true;
    if (d.realizedStatus === "Realized" && d.lastExpectedFinancialsDate) return true;
    return false;
}

function parsePeriodRows(rows: Record<string, unknown>[]): PeriodRow[] {
    return rows
        .map((r) => ({
            entityId: asString(r.EntityId),
            event: asString(r.Event),
            periodType: asString(r.PeriodType),
            asOfDate: asString(r.AsOfDate),
        }))
        // Dropped here rather than at each use site so ignored events cannot reach
        // cadence detection or the cadence-regime walk, which read every row's
        // PeriodType regardless of event.
        .filter((r) => r.entityId && r.asOfDate && !isIgnoredEvent(r.event));
}

/**
 * vw_financials_ApprovedUnapproved carries no DealSrmId column, so rows must
 * be resolved to a deal via EntityId (DealBlotter's EntityId is unique and
 * verified to cover 100% of this view's EntityIds). Rows that don't match
 * the roster are dropped rather than guessed.
 */
function buildEntityIdToDealSrmId(roster: RosterRow[]): Map<string, string> {
    const m = new Map<string, string>();
    for (const deal of roster) {
        if (deal.entityId) m.set(deal.entityId, deal.dealSrmId);
    }
    return m;
}

/**
 * Resolves rows to a deal via EntityId. `knownEntityIds` is the full
 * (unfiltered) roster's EntityId set — a row whose EntityId belongs to a
 * non-reportable deal (realized with no LastExpectedFinancialsDate; excluded
 * deals ARE reportable now, just badged) is expected to drop silently. Only
 * EntityIds absent from the roster entirely are counted as `unmatched` and
 * worth surfacing.
 */
function resolveToDealSrmId(
    rows: PeriodRow[],
    entityIdToDealSrmId: Map<string, string>,
    knownEntityIds: Set<string>,
): { resolved: ResolvedPeriodRow[]; unmatched: number } {
    const resolved: ResolvedPeriodRow[] = [];
    let unmatched = 0;
    for (const r of rows) {
        const dealSrmId = entityIdToDealSrmId.get(r.entityId);
        if (!dealSrmId) {
            if (!knownEntityIds.has(r.entityId)) unmatched++;
            continue;
        }
        resolved.push({ ...r, dealSrmId });
    }
    return { resolved, unmatched };
}

function parseLatestApprover(
    rows: Record<string, unknown>[],
    entityIdToDealSrmId: Map<string, string>,
): Map<string, string> {
    const m = new Map<string, string>();
    for (const r of rows) {
        const dealSrmId = entityIdToDealSrmId.get(asString(r.EntityId));
        const approver = asString(r.LatestApprover);
        if (dealSrmId && approver) m.set(dealSrmId, splitCamel(approver));
    }
    return m;
}

function groupByDeal<T extends { dealSrmId: string }>(rows: T[]): Map<string, T[]> {
    const m = new Map<string, T[]>();
    for (const r of rows) {
        if (!m.has(r.dealSrmId)) m.set(r.dealSrmId, []);
        m.get(r.dealSrmId)!.push(r);
    }
    return m;
}

/** Cadence = PeriodType of the most recently loaded-and-approved period; falls back to the most recently loaded (unapproved) period if the deal has never had an approved period. */
function detectCadence(approvedRows: ResolvedPeriodRow[], unapprovedRows: ResolvedPeriodRow[]): Cadence | null {
    const source = approvedRows.length > 0 ? approvedRows : unapprovedRows;
    if (source.length === 0) return null;
    let latest = source[0];
    for (const r of source) {
        if (r.asOfDate > latest.asOfDate) latest = r;
    }
    if (latest.periodType === "Monthly") return "Monthly";
    if (latest.periodType === "Quarterly") return "Quarterly";
    return null;
}

function quarterlyBase(deal: RosterRow): number {
    return deal.quarterlyDelayDays > 0 ? deal.quarterlyDelayDays : DEFAULT_QUARTERLY_DELAY_DAYS;
}

/**
 * Grace period for one period-end, including the 15-day overdue buffer. The
 * delay column depends on which period is being reported, not only the cadence:
 *
 * - December (Q4 / year-end), any cadence: YearlyDelayDays, since year-end
 *   statements take longer to close and audit.
 * - March, June, September on a Monthly deal: QuarterlyDelayDays, since those
 *   month-ends are also quarter-ends.
 * - Otherwise: MonthlyDelayDays for Monthly deals, QuarterlyDelayDays for Quarterly.
 *
 * A delay of 0 (explicit or blank) falls back to 30 monthly / 45 quarterly; a
 * blank yearly delay falls back to the deal's quarterly delay.
 */
function effectiveDelay(periodEnd: Date, cadence: Cadence, deal: RosterRow): number {
    const month = periodEnd.getUTCMonth();
    let base: number;
    if (month === 11) {
        base = deal.yearlyDelayDays > 0 ? deal.yearlyDelayDays : quarterlyBase(deal);
    } else if (cadence === "Quarterly" || month === 2 || month === 5 || month === 8) {
        base = quarterlyBase(deal);
    } else {
        base = deal.monthlyDelayDays > 0 ? deal.monthlyDelayDays : DEFAULT_MONTHLY_DELAY_DAYS;
    }
    return base + OVERDUE_BUFFER_DAYS;
}

/** Normalises a DAX datetime string to an ISO date, or null when unset/unparseable. */
function isoOrNull(value: string | null): string | null {
    const d = parseISODate(value);
    return d ? toISODate(d) : null;
}

/**
 * Finds where the deal's *current* cadence began, by walking its loaded
 * periods (approved + unapproved) backward from the most recent date and
 * stopping at the first PeriodType that differs from `currentCadence`.
 * A deal that has always reported on one cadence returns its earliest
 * period as `regimeStart`, `oldCadence: null` (no split needed) — this is
 * PeriodType-driven, so it does not re-introduce the mislabeled-PeriodType
 * failure mode fixed by switching to vw_financials_ApprovedUnapproved.
 *
 * At-Close/Legacy At-Close rows are excluded from this walk — At-Close is a
 * one-time snapshot, not a recurring filing, and its PeriodType tag has been
 * observed not to reflect the deal's actual recurring cadence (e.g. a
 * quarterly-reporting deal's At-Close row tagged "Monthly"), which would
 * otherwise register as a spurious cadence change.
 *
 * `oldSegmentEnd` is the actual last date the old cadence was seen (a real
 * data point, so it's already aligned to the old cadence's grid) — NOT
 * derived by stepping `regimeStart` backward, since `regimeStart` is aligned
 * to the *new* cadence and may not fall on the old cadence's grid at all
 * (e.g. a Monthly regimeStart of Jan-31 is not a quarter-end).
 */
function findCadenceRegimeStart(
    rows: ResolvedPeriodRow[],
    currentCadence: Cadence,
): { regimeStart: Date; oldCadence: Cadence | null; oldSegmentEnd: Date | null } {
    const byDate = new Map<string, string>();
    for (const r of rows) {
        if (AT_CLOSE_EVENTS.has(r.event)) continue;
        byDate.set(r.asOfDate, r.periodType);
    }
    const dates = [...byDate.keys()].sort().reverse();
    if (dates.length === 0) {
        // Only an At-Close row exists so far (no periodic filings yet) — nothing to split.
        return { regimeStart: new Date(0), oldCadence: null, oldSegmentEnd: null };
    }

    let regimeStart = parseISODate(dates[0])!;
    let oldCadence: Cadence | null = null;
    let oldSegmentEnd: Date | null = null;
    for (const dateStr of dates) {
        const periodType = byDate.get(dateStr);
        if (periodType === currentCadence) {
            regimeStart = parseISODate(dateStr)!;
        } else {
            oldCadence = periodType === "Monthly" ? "Monthly" : periodType === "Quarterly" ? "Quarterly" : null;
            oldSegmentEnd = parseISODate(dateStr);
            break;
        }
    }
    return { regimeStart, oldCadence, oldSegmentEnd };
}

function earliestDate(dates: Date[]): Date | null {
    if (dates.length === 0) return null;
    return dates.reduce((min, d) => (d.getTime() < min.getTime() ? d : min), dates[0]);
}

function lastNonEmpty(values: string[]): string | null {
    return values.length > 0 ? values[values.length - 1] : null;
}

function secondLastNonEmpty(values: string[]): string | null {
    return values.length >= 2 ? values[values.length - 2] : null;
}

function addDealToGroup(
    map: Map<string, Map<string, DealEntry>>,
    person: string,
    deal: RosterRow,
    periods: OverduePeriodItem[],
    swissHeldSet: Set<string>,
) {
    if (!map.has(person)) map.set(person, new Map());
    const deals = map.get(person)!;
    if (!deals.has(deal.dealSrmId)) {
        deals.set(deal.dealSrmId, {
            dealSrmId: deal.dealSrmId,
            deal: deal.entityName,
            realized: deal.realizedStatus === "Realized",
            firstExpectedFinancialsDate: isoOrNull(deal.firstExpectedFinancialsDate),
            lastExpectedFinancialsDate: isoOrNull(deal.lastExpectedFinancialsDate),
            comment: deal.comment,
            euInvested: deal.euInvested,
            excluded: deal.exclude,
            troubledCredit: deal.troubledCredit,
            swissHeld: swissHeldSet.has(deal.dealSrmId),
            periods: [],
            maxDays: 0,
        });
    }
    const entry = deals.get(deal.dealSrmId)!;
    for (const p of periods) {
        if (!entry.periods.some((x) => x.period === p.period)) entry.periods.push(p);
    }
    entry.maxDays = Math.max(entry.maxDays, ...periods.map((p) => p.days));
}

function finalizeGroups(map: Map<string, Map<string, DealEntry>>): PersonGroup[] {
    const groups: PersonGroup[] = [];
    for (const [person, deals] of map) {
        const dealList = [...deals.values()].map((d) => ({
            ...d,
            periods: [...d.periods].sort((a, b) => a.period.localeCompare(b.period)),
        }));
        dealList.sort((a, b) => b.maxDays - a.maxDays);
        groups.push({
            person,
            deals: dealList,
            maxDays: Math.max(0, ...dealList.map((d) => d.maxDays)),
            periodCount: dealList.reduce((s, d) => s + d.periods.length, 0),
        });
    }
    groups.sort((a, b) => b.maxDays - a.maxDays);
    return groups;
}

interface PreparedDeals {
    roster: RosterRow[];
    swissHeldSet: Set<string>;
    latestApprover: Map<string, string>;
    finByDeal: Map<string, ResolvedPeriodRow[]>;
    unapprByDeal: Map<string, ResolvedPeriodRow[]>;
}

/** Parses and joins the five overdue queries; the shared input to both the Overdue and Status by Fund tabs. */
function prepareDeals(
    rawRoster: Record<string, unknown>[],
    rawFinPeriods: Record<string, unknown>[],
    rawLatestApprover: Record<string, unknown>[],
    rawUnapproved: Record<string, unknown>[],
    rawPosition: Record<string, unknown>[],
): PreparedDeals {
    const fullRoster = parseRoster(rawRoster);
    const roster = fullRoster.filter(isReportable);
    const entityIdToDealSrmId = buildEntityIdToDealSrmId(roster);
    const knownEntityIds = new Set(fullRoster.map((d) => d.entityId).filter(Boolean));

    const { resolved: finPeriods, unmatched: finUnmatched } = resolveToDealSrmId(
        parsePeriodRows(rawFinPeriods),
        entityIdToDealSrmId,
        knownEntityIds,
    );
    const { resolved: unapprovedPeriods, unmatched: unapprUnmatched } = resolveToDealSrmId(
        parsePeriodRows(rawUnapproved),
        entityIdToDealSrmId,
        knownEntityIds,
    );
    if (finUnmatched > 0 || unapprUnmatched > 0) {
        console.warn(`[overdue] vw_financials_ApprovedUnapproved: ${finUnmatched} approved + ${unapprUnmatched} row(s) reference an EntityId not found anywhere in DealBlotter and were dropped.`);
    }

    return {
        roster,
        swissHeldSet: buildSwissHeldSet(rawPosition),
        latestApprover: parseLatestApprover(rawLatestApprover, entityIdToDealSrmId),
        finByDeal: groupByDeal(finPeriods),
        unapprByDeal: groupByDeal(unapprovedPeriods),
    };
}

/** Responsible person for a missing statement: the last named deal professional, else the last name in the deal team. */
function loaderOf(deal: RosterRow): string {
    return lastNonEmpty(deal.professionals) || lastInTeam(deal.dealTeam) || "(Unassigned)";
}

/** Responsible person for an unapproved statement: the deal's latest approver, else the second-to-last deal professional. */
function approverOf(deal: RosterRow, latestApprover: Map<string, string>): string {
    return latestApprover.get(deal.dealSrmId) || secondLastNonEmpty(deal.professionals) || loaderOf(deal);
}

/**
 * The outcome of grading one deal: every period it was expected to have reported,
 * and which of those are not loaded or not approved.
 */
interface DealGrade {
    /** Every expected period-end (ISO date), whether covered or not, oldest first. */
    expected: string[];
    notLoaded: OverduePeriodItem[];
    notApproved: OverduePeriodItem[];
}

/**
 * Grades one deal's filings against its expected-period window. Shared by the
 * Overdue tab (applyGrace = true) and Financials Status by Fund (applyGrace =
 * false), so the two can only differ in the grace period. With grace off, a
 * period is due as soon as it has ended and `days` counts from the period end.
 * Returns null when the deal has no usable cadence or window anchor.
 */
function gradeDeal(
    deal: RosterRow,
    finRows: ResolvedPeriodRow[],
    unapprRows: ResolvedPeriodRow[],
    today: Date,
    applyGrace: boolean,
): DealGrade | null {
    const cadence = detectCadence(finRows, unapprRows);
    if (!cadence) return null;

    const { regimeStart, oldCadence, oldSegmentEnd } = findCadenceRegimeStart([...finRows, ...unapprRows], cadence);
    /** Cadence in force at a period-end: the old one before a cadence switch, else the current one. */
    const cadenceAt = (pe: Date): Cadence =>
        oldCadence && pe.getTime() < regimeStart.getTime() ? oldCadence : cadence;
    // Grace varies by period (December and quarter-end months differ; see effectiveDelay).
    // With grace off the delay is zero: a period is due as soon as it has ended.
    const delayFor = (pe: Date): number => (applyGrace ? effectiveDelay(pe, cadenceAt(pe), deal) : 0);
    const isDue = (pe: Date): boolean => daysBetween(today, addDays(pe, delayFor(pe))) >= 0;

    const approvedPresent = new Set<string>();
    let atCloseBaseline: Date | null = null;
    for (const r of finRows) {
        const pe = parseISODate(r.asOfDate);
        if (!pe) continue;
        if (PERIODIC_EVENTS.has(r.event)) approvedPresent.add(toISODate(pe));
        if (AT_CLOSE_EVENTS.has(r.event)) atCloseBaseline = atCloseBaseline ? maxDate(atCloseBaseline, pe) : pe;
    }
    // An At-Close statement can itself be unapproved (a brand-new deal whose closing
    // financials haven't been signed off yet) — without this, a deal whose only row is an
    // unapproved At-Close has no anchor at all and gets silently dropped from every bucket.
    for (const r of unapprRows) {
        if (!AT_CLOSE_EVENTS.has(r.event)) continue;
        const pe = parseISODate(r.asOfDate);
        if (!pe) continue;
        atCloseBaseline = atCloseBaseline ? maxDate(atCloseBaseline, pe) : pe;
    }

    const unapprovedPeriodic = new Set<string>();
    const presentDates: Date[] = [];
    for (const key of approvedPresent) {
        const d = parseISODate(key);
        if (d) presentDates.push(d);
    }
    for (const r of unapprRows) {
        if (!PERIODIC_EVENTS.has(r.event)) continue;
        const pe = parseISODate(r.asOfDate);
        if (!pe) continue;
        unapprovedPeriodic.add(toISODate(pe));
        presentDates.push(pe);
    }

    // Because grace differs by period, a later period can be due before an earlier one
    // (a Jan month-end on a 30-day delay comes due before a Dec year-end on 120 days).
    // So walk back from the last period to have ended to the latest one already due;
    // that anchors the 12-period lookback, and each period is then checked individually.
    const lastEnded = periodEndAtOrBefore(today, cadence);
    let latestDue = lastEnded;
    for (let i = 0; i < LOOKBACK && !isDue(latestDue); i++) latestDue = stepPeriod(latestDue, cadence, -1);
    // FirstExpectedFinancialsDate is the authoritative start of a deal's reporting
    // obligation, so when set it wins over the derived anchors — mirroring how
    // LastExpectedFinancialsDate caps `end` below. The derived anchors are inference:
    // At-Close is a proxy for "reporting starts after closing", and earliest-loaded
    // can only ever start at what was actually filed, so it structurally cannot detect
    // periods missing *before* the first filing. Anchoring on the expected date fixes
    // that, and equally suppresses false positives for a deal whose obligation began
    // later than its At-Close. Both dated anchors use periodEndOf: the period
    // *containing* the date is the first one owed. For At-Close that is the period
    // ending on the At-Close date when it falls on a period-end (a Mar-31 close on a
    // quarterly deal owes Mar-31), otherwise the next period-end after it (a Nov-30
    // close on a quarterly deal owes Dec-31).
    const firstExpected = parseISODate(deal.firstExpectedFinancialsDate);
    const anchor = firstExpected
        ? periodEndOf(firstExpected, cadence)
        : atCloseBaseline
            ? periodEndOf(atCloseBaseline, cadence)
            : earliestDate(presentDates);
    if (!anchor) return null;

    const windowStart = stepPeriod(latestDue, cadence, -(LOOKBACK - 1));
    const start = maxDate(anchor, windowStart);
    let end = lastEnded;
    if (deal.realizedStatus === "Realized" && deal.lastExpectedFinancialsDate) {
        const lastExpected = parseISODate(deal.lastExpectedFinancialsDate);
        if (lastExpected) end = minDate(periodEndOf(lastExpected, cadence), lastEnded);
    }

    // Split the expected-periods enumeration at the cadence-change boundary (if any) so a
    // deal that genuinely switched cadence mid-window isn't graded against its new cadence
    // for the era it was still on the old one.
    const expected: string[] = [];
    const notLoadedPeriods: OverduePeriodItem[] = [];
    const gradePeriod = (pe: Date) => {
        if (pe.getTime() > end.getTime() || !isDue(pe)) return;
        const key = toISODate(pe);
        expected.push(key);
        if (approvedPresent.has(key) || unapprovedPeriodic.has(key)) return;
        const days = daysBetween(today, addDays(pe, delayFor(pe)));
        if (days > 0) notLoadedPeriods.push({ period: key, days });
    };
    if (oldCadence && oldSegmentEnd && start.getTime() < regimeStart.getTime()) {
        enumeratePeriodsBackward(oldSegmentEnd, start, oldCadence).forEach(gradePeriod);
    }
    const newSegmentStart = oldCadence ? maxDate(start, regimeStart) : start;
    enumeratePeriods(newSegmentStart, end, cadence).forEach(gradePeriod);

    const notApprovedPeriods: OverduePeriodItem[] = [];
    for (const r of unapprRows) {
        if (!NOT_APPROVED_EVENTS.has(r.event)) continue;
        const pe = parseISODate(r.asOfDate);
        if (!pe) continue;
        if (AT_CLOSE_EVENTS.has(r.event)) {
            // At-Close approvals are flagged the moment they're unapproved — no delay/buffer
            // grace period, unlike recurring periodic statements. It's a one-time closing
            // deliverable, not a recurring filing the team needs lead time to submit.
            notApprovedPeriods.push({ period: toISODate(pe), days: Math.max(0, daysBetween(today, pe)) });
            continue;
        }
        if (pe.getTime() < start.getTime() || pe.getTime() > end.getTime()) continue;
        const days = daysBetween(today, addDays(pe, delayFor(pe)));
        if (days > 0) notApprovedPeriods.push({ period: toISODate(pe), days });
    }

    expected.sort();
    return { expected, notLoaded: notLoadedPeriods, notApproved: notApprovedPeriods };
}

/**
 * An Unrealized deal with a First Expected Financials Date that has closed but whose
 * first statement is not yet overdue: today falls between its At Close date and
 * (period-end of First Expected + that period's grace, per effectiveDelay). The due
 * date matches exactly when the Overdue engine, which anchors on the same period-end,
 * would start flagging the period. Cadence comes from the deal's filings; a deal with
 * none yet is assumed Quarterly. A deal with no At Close date is included, since
 * there is no close date to say it has not yet closed.
 */
function preReportingEntry(
    deal: RosterRow,
    finRows: ResolvedPeriodRow[],
    unapprRows: ResolvedPeriodRow[],
    today: Date,
    person: string,
    swissHeldSet: Set<string>,
): PreReportingDeal | null {
    if (deal.realizedStatus !== "Unrealized") return null;
    const firstExpected = parseISODate(deal.firstExpectedFinancialsDate);
    if (!firstExpected) return null;
    const atClose = parseISODate(deal.atCloseDate);
    if (atClose && atClose.getTime() > today.getTime()) return null;

    const detected = detectCadence(finRows, unapprRows);
    const cadence: Cadence = detected ?? "Quarterly";
    const firstPeriod = periodEndOf(firstExpected, cadence);
    const graceDays = effectiveDelay(firstPeriod, cadence, deal);
    const due = addDays(firstPeriod, graceDays);
    const daysUntilDue = daysBetween(due, today);
    if (daysUntilDue < 0) return null;

    return {
        dealSrmId: deal.dealSrmId,
        deal: deal.entityName,
        person,
        atCloseDate: atClose ? toISODate(atClose) : null,
        firstExpectedFinancialsDate: toISODate(firstExpected),
        cadence,
        cadenceAssumed: detected === null,
        graceDays,
        dueDate: toISODate(due),
        daysUntilDue,
        comment: deal.comment,
        excluded: deal.exclude,
        troubledCredit: deal.troubledCredit,
        swissHeld: swissHeldSet.has(deal.dealSrmId),
    };
}

/**
 * Reconciles the deal roster (DealBlotter) against loaded financials
 * (vw_financials_ApprovedUnapproved, split into approved-present rows via
 * Approved="1" and unapproved rows via Approved<>"1") to compute overdue
 * statements. Joins on DealSrmId except for the financials view, which
 * carries no DealSrmId and must be resolved via EntityId (DealBlotter's
 * EntityId — verified unique and a 100% match against this view).
 * See missing-periods-fs-v3-1 skill for the full algorithm this ports
 * (Sections 2-6).
 */
export function buildOverdue(
    rawRoster: Record<string, unknown>[],
    rawFinPeriods: Record<string, unknown>[],
    rawLatestApprover: Record<string, unknown>[],
    rawUnapproved: Record<string, unknown>[],
    rawPosition: Record<string, unknown>[],
): OverdueResult {
    const today = todayUTC();
    const { roster, swissHeldSet, latestApprover, finByDeal, unapprByDeal } = prepareDeals(
        rawRoster, rawFinPeriods, rawLatestApprover, rawUnapproved, rawPosition,
    );

    const notLoadedByPerson = new Map<string, Map<string, DealEntry>>();
    const notApprovedByPerson = new Map<string, Map<string, DealEntry>>();
    const noFinancials: NoFinancialsDeal[] = [];
    const preReporting: PreReportingDeal[] = [];
    const statusRows: StatusRow[] = [];

    for (const deal of roster) {
        const finRows = finByDeal.get(deal.dealSrmId) ?? [];
        const unapprRows = unapprByDeal.get(deal.dealSrmId) ?? [];
        const person = loaderOf(deal);

        const pre = preReportingEntry(deal, finRows, unapprRows, today, person, swissHeldSet);
        if (pre) preReporting.push(pre);

        // Every Unrealized deal must have an approved At Close statement. Checking for that
        // period specifically (rather than for "any filing") catches a deal that files Periodic
        // statements but never had its At Close loaded. Any unapproved At Close row is also
        // listed, even alongside an approved one: a reloaded At Close keeps the old approved
        // row in the view next to the new unapproved one, and the reload needs approval again.
        const hasAtClose = finRows.some((r) => AT_CLOSE_EVENTS.has(r.event));
        const hasUnapprovedAtClose = unapprRows.some((r) => AT_CLOSE_EVENTS.has(r.event));
        if (
            deal.realizedStatus === "Unrealized" &&
            (hasUnapprovedAtClose || !hasAtClose) &&
            pastNoFinancialsGrace(deal, today)
        ) {
            const atCloseStatus: AtCloseStatus = hasUnapprovedAtClose ? "Pending Approval" : "Missing";
            noFinancials.push({
                dealSrmId: deal.dealSrmId,
                deal: deal.entityName,
                person,
                atCloseDate: isoOrNull(deal.atCloseDate),
                atCloseStatus,
                comment: deal.comment,
                excluded: deal.exclude,
                troubledCredit: deal.troubledCredit,
                swissHeld: swissHeldSet.has(deal.dealSrmId),
            });
            // A Pending Approval At Close already gets a Not Approved status row below.
            if (atCloseStatus === "Missing") {
                statusRows.push({
                    deal: deal.entityName,
                    periods: "—",
                    loadingStatus: "No Financials",
                    responsible: person,
                    realizedStatus: deal.realizedStatus,
                    excluded: deal.exclude,
                    troubledCredit: deal.troubledCredit,
                    swissHeld: swissHeldSet.has(deal.dealSrmId),
                });
            }
        }

        if (finRows.length === 0 && unapprRows.length === 0) continue;

        const grade = gradeDeal(deal, finRows, unapprRows, today, true);
        if (!grade) continue;
        const { notLoaded: notLoadedPeriods, notApproved: notApprovedPeriods } = grade;

        if (notLoadedPeriods.length > 0) {
            addDealToGroup(notLoadedByPerson, person, deal, notLoadedPeriods, swissHeldSet);
            statusRows.push({
                deal: deal.entityName,
                periods: notLoadedPeriods.map((p) => p.period).join(", "),
                loadingStatus: "Not Loaded",
                responsible: person,
                realizedStatus: deal.realizedStatus,
                excluded: deal.exclude,
                troubledCredit: deal.troubledCredit,
                swissHeld: swissHeldSet.has(deal.dealSrmId),
            });
        }
        if (notApprovedPeriods.length > 0) {
            const approverPerson = approverOf(deal, latestApprover);
            addDealToGroup(notApprovedByPerson, approverPerson, deal, notApprovedPeriods, swissHeldSet);
            statusRows.push({
                deal: deal.entityName,
                periods: notApprovedPeriods.map((p) => p.period).join(", "),
                loadingStatus: "Not Approved",
                responsible: approverPerson,
                realizedStatus: deal.realizedStatus,
                excluded: deal.exclude,
                troubledCredit: deal.troubledCredit,
                swissHeld: swissHeldSet.has(deal.dealSrmId),
            });
        }
    }

    const notLoaded = finalizeGroups(notLoadedByPerson);
    const notApproved = finalizeGroups(notApprovedByPerson);

    const alerts: OverdueAlert[] = [];
    for (const group of [...notLoaded, ...notApproved]) {
        for (const d of group.deals) {
            if (d.comment) alerts.push({ deal: d.deal, person: group.person, comment: d.comment });
        }
    }
    for (const nf of noFinancials) {
        const deal = roster.find((r) => r.dealSrmId === nf.dealSrmId);
        if (deal?.comment) alerts.push({ deal: nf.deal, person: nf.person, comment: deal.comment });
    }

    const allDeals = new Set([...notLoaded, ...notApproved].flatMap((g) => g.deals.map((d) => d.dealSrmId)));
    statusRows.sort((a, b) => a.deal.localeCompare(b.deal));

    return {
        notLoaded,
        notApproved,
        noFinancials,
        preReporting: preReporting.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
        statusRows,
        alerts,
        totalDealsOverdue: allDeals.size,
        notLoadedPeriods: notLoaded.reduce((s, g) => s + g.periodCount, 0),
        notApprovedPeriods: notApproved.reduce((s, g) => s + g.periodCount, 0),
        maxDaysOverdue: Math.max(0, ...notLoaded.map((g) => g.maxDays), ...notApproved.map((g) => g.maxDays)),
    };
}

export type PeriodStatus = "Not Loaded" | "Not Approved" | "Approved";

export interface PeriodStatusDeal {
    dealSrmId: string;
    deal: string;
    realized: boolean;
    firstExpectedFinancialsDate: string | null;
    lastExpectedFinancialsDate: string | null;
    status: PeriodStatus;
    /** Who owns the status: the loader for Not Loaded and Approved, the approver for Not Approved. */
    person: string;
    /** Days since the period ended. */
    days: number;
    comment: string | null;
    euInvested: boolean;
    excluded: boolean;
    troubledCredit: boolean;
    swissHeld: boolean;
}

/**
 * Status of every deal for one period-end, using exactly the Overdue tab's sources,
 * scope and rules but with no grace period: a period is due as soon as it has ended.
 * A deal is included only when `periodEnd` falls inside its expected-period window
 * (same anchor, Last Expected cap, cadence and 12-period lookback as the Overdue tab).
 * Deals with no filings at all have no window and are not included, matching how the
 * Overdue tab keeps them in the separate No Financials list.
 *
 * Status precedence when both apply (an unapproved At Close on the same date as a
 * missing Periodic statement): Not Loaded, then Not Approved, then Approved.
 */
export function buildPeriodStatus(
    periodEnd: string,
    rawRoster: Record<string, unknown>[],
    rawFinPeriods: Record<string, unknown>[],
    rawLatestApprover: Record<string, unknown>[],
    rawUnapproved: Record<string, unknown>[],
    rawPosition: Record<string, unknown>[],
): PeriodStatusDeal[] {
    const today = todayUTC();
    const target = parseISODate(periodEnd);
    // A period that hasn't ended yet can't be graded without a grace period.
    if (!target || target.getTime() >= today.getTime()) return [];
    const { roster, swissHeldSet, latestApprover, finByDeal, unapprByDeal } = prepareDeals(
        rawRoster, rawFinPeriods, rawLatestApprover, rawUnapproved, rawPosition,
    );
    const days = daysBetween(today, target);

    const out: PeriodStatusDeal[] = [];
    for (const deal of roster) {
        const finRows = finByDeal.get(deal.dealSrmId) ?? [];
        const unapprRows = unapprByDeal.get(deal.dealSrmId) ?? [];
        if (finRows.length === 0 && unapprRows.length === 0) continue;

        const grade = gradeDeal(deal, finRows, unapprRows, today, false);
        if (!grade || !grade.expected.includes(periodEnd)) continue;

        const status: PeriodStatus = grade.notLoaded.some((p) => p.period === periodEnd)
            ? "Not Loaded"
            : grade.notApproved.some((p) => p.period === periodEnd)
                ? "Not Approved"
                : "Approved";
        out.push({
            dealSrmId: deal.dealSrmId,
            deal: deal.entityName,
            realized: deal.realizedStatus === "Realized",
            firstExpectedFinancialsDate: isoOrNull(deal.firstExpectedFinancialsDate),
            lastExpectedFinancialsDate: isoOrNull(deal.lastExpectedFinancialsDate),
            status,
            person: status === "Not Approved" ? approverOf(deal, latestApprover) : loaderOf(deal),
            days,
            comment: deal.comment,
            euInvested: deal.euInvested,
            excluded: deal.exclude,
            troubledCredit: deal.troubledCredit,
            swissHeld: swissHeldSet.has(deal.dealSrmId),
        });
    }
    return out;
}
