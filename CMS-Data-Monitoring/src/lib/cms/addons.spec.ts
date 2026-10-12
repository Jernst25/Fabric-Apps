import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildAddOns } from "./addons";

const TODAY = new Date("2026-10-09T00:00:00Z");

/** Column shape matches the aliases in queries/addons/addon-coverage.dax. */
function coverageRow(over: Record<string, unknown> = {}) {
    return {
        DealSrmId: "INDE02427",
        InvestmentDealFullCode: "EYE1-EYEC",
        AddOnDate: "2026-01-30T00:00:00",
        Funds: "ELDL2, EUDL2",
        HasFinancials: false,
        HasCapitalStructure: false,
        ...over,
    };
}

/** Column shape matches the aliases in queries/overdue/roster.dax. */
function rosterRow(over: Record<string, unknown> = {}) {
    return {
        DealSrmId: "INDE02427",
        EntityName: "Eye Care Partners",
        RealizedUnrealizedStatus: "Unrealized",
        ExcludeFromReporting: null,
        DealProfessional1: "Joyce Lu",
        DealProfessional2: "Kenneth Borton",
        DealTeam: "Joyce Lu; Kenneth Borton",
        EUInvested: "Yes",
        TroubledCredit: "No",
        ...over,
    };
}

describe("buildAddOns", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(TODAY);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        [false, false, "Missing Both"],
        [false, true, "Missing Financials"],
        [true, false, "Missing Capital Structure"],
        [true, true, "Complete"],
    ])("financials=%s, capital structure=%s is %s", (hasFin, hasCap, status) => {
        const [item] = buildAddOns([coverageRow({ HasFinancials: hasFin, HasCapitalStructure: hasCap })], [rosterRow()], []).items;
        expect(item.status).toBe(status);
    });

    it("takes name, responsible person and flags from the blotter", () => {
        const [item] = buildAddOns([coverageRow()], [rosterRow()], []).items;
        expect(item).toMatchObject({
            deal: "Eye Care Partners",
            person: "Kenneth Borton",
            addOnDate: "2026-01-30",
            daysSince: 252,
            inBlotter: true,
            euInvested: true,
            realizedStatus: "Unrealized",
        });
    });

    it("falls back to the full code for a deal missing from the blotter", () => {
        const [item] = buildAddOns([coverageRow()], [], []).items;
        expect(item).toMatchObject({ deal: "EYE1-EYEC", person: "(Not on Deal Blotter)", inBlotter: false });
    });

    it("marks Swiss Held deals from the Position Table", () => {
        const position = [{ "Investment Deal SRM ID": "INDE02427", Fund: "SwHYS A" }];
        expect(buildAddOns([coverageRow()], [rosterRow()], position).items[0].swissHeld).toBe(true);
    });

    it("sorts the most recent add-ons first", () => {
        const items = buildAddOns(
            [coverageRow({ AddOnDate: "2024-03-01T00:00:00" }), coverageRow({ AddOnDate: "2026-09-10T00:00:00" })],
            [rosterRow()],
            [],
        ).items;
        expect(items.map((i) => i.addOnDate)).toEqual(["2026-09-10", "2024-03-01"]);
    });
});
