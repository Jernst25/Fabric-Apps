import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuarterly, recentQuarterEnds } from "./quarterly";

const TODAY = new Date("2026-10-16T00:00:00Z");

/** Column shape matches the aliases in queries/overdue/roster.dax. */
function rosterRow(over: Record<string, unknown> = {}) {
    return {
        DealSrmId: "INDE00001",
        EntityId: "E1",
        EntityName: "Acme Corp",
        RealizedUnrealizedStatus: "Unrealized",
        ExcludeFromReporting: null,
        FirstExpectedFinancialsDate: null,
        LastExpectedFinancialsDate: null,
        MonthlyDelayDays: 30,
        QuarterlyDelayDays: 45,
        DealProfessional1: "Joyce Lu",
        DealProfessional2: "Kenneth Borton",
        DealTeam: "Joyce Lu; Kenneth Borton",
        Comment: null,
        EUInvested: "No",
        TroubledCredit: "No",
        ...over,
    };
}

/** Column shape matches queries/overdue/financials-periods.dax and unapproved-periods.dax. */
function periodRow(asOfDate: string, event = "Periodic", periodType = "Quarterly", entityId = "E1") {
    return { EntityId: entityId, Event: event, PeriodType: periodType, AsOfDate: `${asOfDate}T00:00:00` };
}

const Q3_2026 = { end: "2026-09-30", label: "Q3 2026" };
const AT_CLOSE = periodRow("2025-12-31", "At Close");
const QUARTERS_TO_JUN = ["2026-03-31", "2026-06-30"].map((d) => periodRow(d));

function statusFor(approved: Record<string, unknown>[], unapproved: Record<string, unknown>[] = [], roster = [rosterRow()]) {
    return buildQuarterly(Q3_2026, roster, approved, [], unapproved, []).deals;
}

describe("recentQuarterEnds", () => {
    it("lists the four quarter-ends before today, newest first", () => {
        expect(recentQuarterEnds(TODAY)).toEqual([
            { end: "2026-09-30", label: "Q3 2026" },
            { end: "2026-06-30", label: "Q2 2026" },
            { end: "2026-03-31", label: "Q1 2026" },
            { end: "2025-12-31", label: "Q4 2025" },
        ]);
    });

    it("does not offer a quarter that ends today", () => {
        expect(recentQuarterEnds(new Date("2026-09-30T00:00:00Z"))[0].end).toBe("2026-06-30");
    });
});

describe("buildQuarterly (no grace period)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("flags a quarter as Not Loaded the moment it ends, with no grace period", () => {
        // 16 days after quarter-end: well inside the Overdue tab's 45 + 15 day grace.
        const [deal] = statusFor([AT_CLOSE, ...QUARTERS_TO_JUN]);
        expect(deal).toMatchObject({ status: "Not Loaded", person: "Kenneth Borton", days: 16 });
    });

    it("marks an approved Periodic statement as Approved", () => {
        expect(statusFor([AT_CLOSE, ...QUARTERS_TO_JUN, periodRow("2026-09-30")])[0].status).toBe("Approved");
    });

    it("marks an unapproved Periodic statement as Not Approved, owned by the latest approver", () => {
        const deals = buildQuarterly(
            Q3_2026,
            [rosterRow()],
            [AT_CLOSE, ...QUARTERS_TO_JUN],
            [{ EntityId: "E1", LatestApprover: "MarkBernier" }],
            [periodRow("2026-09-30")],
            [],
        ).deals;
        expect(deals[0]).toMatchObject({ status: "Not Approved", person: "Mark Bernier" });
    });

    it("leaves out a deal whose window starts after the quarter", () => {
        expect(statusFor([periodRow("2026-12-31", "At Close")])).toEqual([]);
    });

    it("leaves out a realized deal capped before the quarter by its Last Expected date", () => {
        const roster = [rosterRow({ RealizedUnrealizedStatus: "Realized", LastExpectedFinancialsDate: "2026-06-30T00:00:00" })];
        expect(statusFor([AT_CLOSE, ...QUARTERS_TO_JUN], [], roster)).toEqual([]);
    });

    it("leaves out deals with no filings at all, as the Overdue tab does", () => {
        expect(statusFor([])).toEqual([]);
    });

    it("grades a monthly deal on the quarter's final month-end", () => {
        const monthly = ["2026-07-31", "2026-08-31"].map((d) => periodRow(d, "Periodic", "Monthly"));
        const [deal] = statusFor([periodRow("2026-06-30", "At Close", "Monthly"), periodRow("2026-06-30", "Periodic", "Monthly"), ...monthly]);
        expect(deal.status).toBe("Not Loaded");
    });

    it("groups Not Loaded deals by responsible person", () => {
        const roster = [rosterRow(), rosterRow({ DealSrmId: "INDE00002", EntityId: "E2", EntityName: "Beta LLC" })];
        const approved = [AT_CLOSE, ...QUARTERS_TO_JUN, periodRow("2025-12-31", "At Close", "Quarterly", "E2"), periodRow("2026-06-30", "Periodic", "Quarterly", "E2")];
        const result = buildQuarterly(Q3_2026, roster, approved, [], [], []);
        expect(result.notLoaded).toEqual([
            expect.objectContaining({ person: "Kenneth Borton", deals: [expect.objectContaining({ deal: "Acme Corp" }), expect.objectContaining({ deal: "Beta LLC" })] }),
        ]);
    });
});
