import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOverdue } from "./overdue";

/**
 * buildOverdue reads the wall clock via todayUTC(), so every test here pins the
 * date. 2026-09-09 is the date the At-Exit bug was observed in production
 * against Brooklyn Bedding (INDE02250).
 */
const TODAY = new Date("2026-09-09T00:00:00Z");

/** Column shape matches the aliases in queries/overdue/roster.dax. */
function rosterRow(over: Record<string, unknown> = {}) {
    return {
        DealSrmId: "INDE02250",
        EntityId: "E1",
        EntityName: "Brooklyn Bedding",
        RealizedUnrealizedStatus: "Realized",
        ExcludeFromReporting: "0",
        FirstExpectedFinancialsDate: null,
        LastExpectedFinancialsDate: "2025-09-30T00:00:00",
        MonthlyDelayDays: 30,
        QuarterlyDelayDays: 45,
        DealProfessional1: "Joyce Lu",
        DealTeam: "Joyce Lu",
        Comment: null,
        EUInvested: null,
        TroubledCredit: null,
        ...over,
    };
}

/** Column shape matches queries/overdue/financials-periods.dax. */
function periodRow(asOfDate: string, event = "Periodic", periodType = "Quarterly") {
    return { EntityId: "E1", Event: event, PeriodType: periodType, AsOfDate: `${asOfDate}T00:00:00` };
}

/** The quarters Brooklyn Bedding filed normally, before its exit period. */
const QUARTERS_2023_09_TO_2025_06 = [
    "2023-09-30", "2023-12-31", "2024-03-31", "2024-06-30",
    "2024-09-30", "2024-12-31", "2025-03-31", "2025-06-30",
];

function periodsIn(groups: ReturnType<typeof buildOverdue>["notLoaded"]) {
    return groups.flatMap((g) => g.deals.flatMap((d) => d.periods.map((p) => p.period)));
}

function overduePeriodsFor(approved: Record<string, unknown>[], unapproved: Record<string, unknown>[] = []) {
    return periodsIn(buildOverdue([rosterRow()], approved, [], unapproved, []).notLoaded);
}

function notApprovedPeriodsFor(approved: Record<string, unknown>[], unapproved: Record<string, unknown>[]) {
    return periodsIn(buildOverdue([rosterRow()], approved, [], unapproved, []).notApproved);
}

describe("buildOverdue event handling", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("treats an At Exit filing as satisfying its period", () => {
        const approved = [
            periodRow("2021-10-31", "At Close", "Monthly"),
            ...QUARTERS_2023_09_TO_2025_06.map((d) => periodRow(d)),
            // The exit filing at exactly LastExpectedFinancialsDate.
            periodRow("2025-09-30", "At Exit"),
        ];

        expect(overduePeriodsFor(approved)).toEqual([]);
    });

    it("reports the exit period as missing when no filing covers it", () => {
        const approved = [
            periodRow("2021-10-31", "At Close", "Monthly"),
            ...QUARTERS_2023_09_TO_2025_06.map((d) => periodRow(d)),
        ];

        expect(overduePeriodsFor(approved)).toEqual(["2025-09-30"]);
    });

    it("flags an unapproved At Exit filing as not approved, not as missing", () => {
        const approved = [
            periodRow("2021-10-31", "At Close", "Monthly"),
            ...QUARTERS_2023_09_TO_2025_06.map((d) => periodRow(d)),
        ];
        const unapproved = [periodRow("2025-09-30", "At Exit")];

        // Present, so not missing; unapproved, so it must surface somewhere.
        expect(overduePeriodsFor(approved, unapproved)).toEqual([]);
        expect(notApprovedPeriodsFor(approved, unapproved)).toEqual(["2025-09-30"]);
    });

    it("does not anchor the expected-period window on a Legacy At Close", () => {
        // Unrealized so nothing caps `end`; monthly so the window is the last 12 months.
        const roster = [rosterRow({ RealizedUnrealizedStatus: "Unrealized", LastExpectedFinancialsDate: null })];
        const approved = [
            periodRow("2025-08-31", "Legacy At Close", "Monthly"),
            // Reporting actually starts here, three months after the legacy close.
            ...["2025-11-30", "2025-12-31", "2026-01-31", "2026-02-28",
                "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"]
                .map((d) => periodRow(d, "Periodic", "Monthly")),
        ];

        // Anchoring on the legacy close would expect (and miss) 2025-09-30 and 2025-10-31.
        expect(periodsIn(buildOverdue(roster, approved, [], [], []).notLoaded)).toEqual([]);
    });

    it.each(["Add On", "Add-on"])("ignores %s filings rather than counting them as coverage", (event) => {
        const approved = [
            periodRow("2021-10-31", "At Close", "Monthly"),
            ...QUARTERS_2023_09_TO_2025_06.filter((d) => d !== "2024-09-30").map((d) => periodRow(d)),
            // 2024-09-30's only filing is an add-on, so the quarter stays uncovered.
            periodRow("2024-09-30", event),
            periodRow("2025-09-30", "At Exit"),
        ];

        expect(overduePeriodsFor(approved)).toEqual(["2024-09-30"]);
    });
});

describe("At Close window anchor", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    /** An Unrealized monthly deal with no First Expected date, so At Close anchors the window. */
    function notLoadedFor(approved: Record<string, unknown>[]) {
        const roster = [rosterRow({ RealizedUnrealizedStatus: "Unrealized", LastExpectedFinancialsDate: null })];
        return periodsIn(buildOverdue(roster, approved, [], [], []).notLoaded);
    }

    // TODAY is 2026-09-09; monthly grace is 30 + 15 days, so 2026-06-30 is the last period due.
    const APR_TO_JUN = ["2026-04-30", "2026-05-31", "2026-06-30"].map((d) => periodRow(d, "Periodic", "Monthly"));

    it("expects the period ending on the At Close date, and At Close does not cover it", () => {
        const approved = [periodRow("2026-03-31", "At Close", "Monthly"), ...APR_TO_JUN];
        expect(notLoadedFor(approved)).toEqual(["2026-03-31"]);
    });

    it("is satisfied by a Periodic statement on the At Close date", () => {
        const approved = [
            periodRow("2026-03-31", "At Close", "Monthly"),
            periodRow("2026-03-31", "Periodic", "Monthly"),
            ...APR_TO_JUN,
        ];
        expect(notLoadedFor(approved)).toEqual([]);
    });

    it("starts at the next period-end when At Close falls mid-period", () => {
        const approved = [periodRow("2026-03-15", "At Close", "Monthly"), periodRow("2026-03-31", "Periodic", "Monthly"), ...APR_TO_JUN];
        expect(notLoadedFor(approved)).toEqual([]);
    });
});

describe("No Financials grace period", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    /** An Unrealized deal with no filings at all, closed `atClose`. */
    function noFinancialsFor(atClose: string | null) {
        const roster = [rosterRow({
            RealizedUnrealizedStatus: "Unrealized",
            LastExpectedFinancialsDate: null,
            AtCloseDate: atClose === null ? null : `${atClose}T00:00:00`,
        })];
        return buildOverdue(roster, [], [], [], []).noFinancials;
    }

    it("hides a deal that closed inside the 5-day grace period", () => {
        // TODAY is 2026-09-09, so this deal is 4 days old.
        expect(noFinancialsFor("2026-09-05")).toEqual([]);
    });

    it("shows a deal exactly 5 days after close", () => {
        expect(noFinancialsFor("2026-09-04").map((d) => d.atCloseDate)).toEqual(["2026-09-04"]);
    });

    it("shows a deal well past its grace period", () => {
        expect(noFinancialsFor("2025-01-15").map((d) => d.atCloseDate)).toEqual(["2025-01-15"]);
    });

    it("shows a deal with no At Close date on record", () => {
        expect(noFinancialsFor(null).map((d) => d.atCloseDate)).toEqual([null]);
    });

    it("keeps a held-back deal out of the status table too", () => {
        const roster = [rosterRow({
            RealizedUnrealizedStatus: "Unrealized",
            LastExpectedFinancialsDate: null,
            AtCloseDate: "2026-09-08T00:00:00",
        })];
        expect(buildOverdue(roster, [], [], [], []).statusRows).toEqual([]);
    });
});

describe("Grace period by period-end month", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    function notLoadedOn(today: string, over: Record<string, unknown>, approved: Record<string, unknown>[]) {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(`${today}T00:00:00Z`));
        const roster = [rosterRow({ RealizedUnrealizedStatus: "Unrealized", LastExpectedFinancialsDate: null, ...over })];
        return buildOverdue(roster, approved, [], [], []).notLoaded.flatMap((g) => g.deals.flatMap((d) => d.periods));
    }

    const monthlyDelays = { MonthlyDelayDays: 30, QuarterlyDelayDays: 60, YearlyDelayDays: 120 };

    it("gives a Monthly deal its quarterly delay on a quarter-end month (September)", () => {
        // Sep-30 + 60 + 15 = Dec-14, so Sep is not yet overdue on Nov-20 (the monthly rule would say Nov-14).
        const approved = [
            periodRow("2026-05-31", "At Close", "Monthly"),
            periodRow("2026-05-31", "Periodic", "Monthly"),
            periodRow("2026-06-30", "Periodic", "Monthly"),
            periodRow("2026-07-31", "Periodic", "Monthly"),
        ];
        const periods = notLoadedOn("2026-11-20", monthlyDelays, approved);
        expect(periods.map((p) => p.period)).toEqual(["2026-08-31"]);
    });

    it("gives a Quarterly deal its yearly delay on December", () => {
        const approved = [
            periodRow("2026-06-30", "At Close", "Quarterly"),
            periodRow("2026-06-30", "Periodic", "Quarterly"),
            periodRow("2026-09-30", "Periodic", "Quarterly"),
        ];
        const over = { QuarterlyDelayDays: 45, YearlyDelayDays: 120 };
        // Dec-31 + 120 + 15 = May-15: not due in March (the quarterly rule would have flagged it).
        expect(notLoadedOn("2027-03-15", over, approved)).toEqual([]);
        expect(notLoadedOn("2027-05-20", over, approved)).toEqual([{ period: "2026-12-31", days: 5 }]);
    });

    it("can flag a January month-end while December is still inside its yearly grace", () => {
        const approved = [
            periodRow("2026-10-31", "At Close", "Monthly"),
            periodRow("2026-10-31", "Periodic", "Monthly"),
            periodRow("2026-11-30", "Periodic", "Monthly"),
        ];
        // Jan-31 + 45 = Mar-17 is past; Dec-31 + 135 = May-15 is not.
        expect(notLoadedOn("2027-03-20", monthlyDelays, approved)).toEqual([{ period: "2027-01-31", days: 3 }]);
    });

    it("falls back to the quarterly delay when the yearly delay is blank", () => {
        const approved = [
            periodRow("2026-06-30", "At Close", "Quarterly"),
            periodRow("2026-06-30", "Periodic", "Quarterly"),
            periodRow("2026-09-30", "Periodic", "Quarterly"),
        ];
        // Dec-31 + 45 + 15 = Mar-1.
        const periods = notLoadedOn("2027-03-05", { QuarterlyDelayDays: 45, YearlyDelayDays: null }, approved);
        expect(periods).toEqual([{ period: "2026-12-31", days: 4 }]);
    });
});

describe("At Close check (New Deals with No Financials)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const roster = [rosterRow({
        RealizedUnrealizedStatus: "Unrealized",
        LastExpectedFinancialsDate: null,
        AtCloseDate: "2026-06-15T00:00:00",
    })];

    it("omits a deal with an approved At Close", () => {
        const approved = [periodRow("2026-06-30", "At Close")];
        expect(buildOverdue(roster, approved, [], [], []).noFinancials).toEqual([]);
    });

    it("lists a deal whose only At Close is unapproved as Pending Approval, without a No Financials status row", () => {
        const result = buildOverdue(roster, [], [], [periodRow("2026-06-30", "At Close")], []);
        expect(result.noFinancials.map((d) => d.atCloseStatus)).toEqual(["Pending Approval"]);
        expect(result.statusRows.map((r) => r.loadingStatus)).not.toContain("No Financials");
    });

    it("lists a reloaded At Close (approved row plus a new unapproved one) as Pending Approval", () => {
        const approved = [periodRow("2026-06-30", "At Close")];
        const unapproved = [periodRow("2026-06-30", "At Close")];
        const result = buildOverdue(roster, approved, [], unapproved, []);
        expect(result.noFinancials.map((d) => d.atCloseStatus)).toEqual(["Pending Approval"]);
    });

    it("lists a deal that files Periodic statements but has no At Close as Missing", () => {
        const approved = [periodRow("2026-06-30", "Periodic")];
        const result = buildOverdue(roster, approved, [], [], []);
        expect(result.noFinancials.map((d) => d.atCloseStatus)).toEqual(["Missing"]);
    });
});

describe("Closed deals not yet reporting", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    function preReportingFor(over: Record<string, unknown>, approved: Record<string, unknown>[] = []) {
        const roster = [rosterRow({
            RealizedUnrealizedStatus: "Unrealized",
            LastExpectedFinancialsDate: null,
            AtCloseDate: "2026-08-15T00:00:00",
            QuarterlyDelayDays: 45,
            YearlyDelayDays: 120,
            ...over,
        })];
        return buildOverdue(roster, approved, [], [], []).preReporting;
    }

    it("lists a closed deal before its first statement is due, assuming Quarterly with no filings", () => {
        const [d] = preReportingFor({ FirstExpectedFinancialsDate: "2026-09-30T00:00:00" });
        expect(d).toMatchObject({
            cadence: "Quarterly",
            cadenceAssumed: true,
            graceDays: 60,
            dueDate: "2026-11-29",
            daysUntilDue: 81,
            atCloseDate: "2026-08-15",
            firstExpectedFinancialsDate: "2026-09-30",
        });
    });

    it("uses the yearly delay when the first expected period is December", () => {
        const [d] = preReportingFor({ FirstExpectedFinancialsDate: "2026-12-31T00:00:00" });
        expect(d.graceDays).toBe(135);
        expect(d.dueDate).toBe("2027-05-15");
    });

    it("reads the cadence from the At Close filing when there is one", () => {
        const [d] = preReportingFor(
            { FirstExpectedFinancialsDate: "2026-09-30T00:00:00", MonthlyDelayDays: 30 },
            [periodRow("2026-08-31", "At Close", "Monthly")],
        );
        // Sep is a quarter-end month, so the monthly deal gets 45 + 15.
        expect(d).toMatchObject({ cadence: "Monthly", cadenceAssumed: false, dueDate: "2026-11-29" });
    });

    it("drops a deal once its first statement is past due", () => {
        expect(preReportingFor({ FirstExpectedFinancialsDate: "2026-03-31T00:00:00" })).toEqual([]);
    });

    it("drops a deal that has not closed yet, and one with no First Expected date", () => {
        expect(preReportingFor({ FirstExpectedFinancialsDate: "2026-09-30T00:00:00", AtCloseDate: "2026-10-01T00:00:00" })).toEqual([]);
        expect(preReportingFor({ FirstExpectedFinancialsDate: null })).toEqual([]);
    });
});
