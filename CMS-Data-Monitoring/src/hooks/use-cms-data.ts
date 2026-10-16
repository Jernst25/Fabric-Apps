import { useMemo, useState } from "react";
import { anomalyFinancials, anomalyCovenants, anomalyDealBlotter, anomalySecMaster } from "@/queries/anomaly";
import {
    overdueRoster,
    overdueFinancialsPeriods,
    overdueLatestApprover,
    overdueUnapprovedPeriods,
} from "@/queries/overdue";
import { quarterlyPositionTable } from "@/queries/quarterly";
import { addOnCoverage } from "@/queries/addons";
import { useSequentialQueries } from "./use-sequential-queries";
import { rowsToRecords } from "@/lib/dax";
import { buildCompanyFlags, detectAnomalies, type Anomaly, type CompanyFlags } from "@/lib/cms/anomaly-rules";
import { buildOverdue, type OverdueResult } from "@/lib/cms/overdue";
import { buildQuarterly, recentQuarterEnds, type QuarterOption, type QuarterlyResult } from "@/lib/cms/quarterly";
import { buildAddOns, type AddOnsResult } from "@/lib/cms/addons";

export interface CmsData {
    isLoading: boolean;
    error: Error | undefined;
    anomalies: Anomaly[] | null;
    companyFlags: Map<string, CompanyFlags>;
    overdue: OverdueResult | null;
    quarterly: QuarterlyResult | null;
    addOns: AddOnsResult | null;
    /** Selectable quarters, newest first; derived from today's date. */
    quarterOptions: QuarterOption[];
    quarter: QuarterOption;
    setQuarter: (q: QuarterOption) => void;
    refetch: () => Promise<void>;
}

/**
 * Fetches every DAX query backing the CMS tabs, in sequence (the semantic
 * model times out under concurrent query load), and derives the anomaly,
 * overdue, quarterly and add-on view models used by the tabs and the
 * Executive Snapshot banner.
 */
export function useCmsData(): CmsData {
    const quarterOptions = useMemo(() => recentQuarterEnds(), []);
    const [quarter, setQuarter] = useState<QuarterOption>(() => quarterOptions[0]);

    const specs = useMemo(
        () => [
            anomalyFinancials(),
            anomalyCovenants(),
            anomalyDealBlotter(),
            anomalySecMaster(),
            overdueRoster(),
            overdueFinancialsPeriods(),
            overdueLatestApprover(),
            overdueUnapprovedPeriods(),
            quarterlyPositionTable(),
            addOnCoverage(),
        ],
        [],
    );
    const { results, isLoading, error, refetch } = useSequentialQueries(specs);

    const [
        finRes, covRes, blotRes, secRes,
        rosterRes, finPeriodsRes, latestApproverRes, unapprovedPeriodsRes,
        qPositionRes,
        addOnCoverageRes,
    ] = results;

    const anomalies = useMemo(() => {
        if (finRes?.status !== "success" || covRes?.status !== "success" || blotRes?.status !== "success" || secRes?.status !== "success") {
            return null;
        }
        return detectAnomalies(
            rowsToRecords(finRes.table),
            rowsToRecords(covRes.table),
            rowsToRecords(blotRes.table),
            rowsToRecords(secRes.table),
        );
    }, [finRes, covRes, blotRes, secRes]);

    // Position Table backs the Swiss Held filter across all tabs, in addition to Quarterly's
    // own fund-badge lookup — fetched once here and shared by all three domain builders below.
    const positionRows = useMemo(
        () => (qPositionRes?.status === "success" ? rowsToRecords(qPositionRes.table) : []),
        [qPositionRes],
    );

    const companyFlags = useMemo(() => {
        if (blotRes?.status !== "success") return new Map<string, CompanyFlags>();
        return buildCompanyFlags(rowsToRecords(blotRes.table), positionRows);
    }, [blotRes, positionRows]);

    const overdue = useMemo(() => {
        if (
            rosterRes?.status !== "success" ||
            finPeriodsRes?.status !== "success" ||
            latestApproverRes?.status !== "success" ||
            unapprovedPeriodsRes?.status !== "success"
        ) {
            return null;
        }
        return buildOverdue(
            rowsToRecords(rosterRes.table),
            rowsToRecords(finPeriodsRes.table),
            rowsToRecords(latestApproverRes.table),
            rowsToRecords(unapprovedPeriodsRes.table),
            positionRows,
        );
    }, [rosterRes, finPeriodsRes, latestApproverRes, unapprovedPeriodsRes, positionRows]);

    // Same four overdue queries as the Overdue tab; only the grace period differs (see buildPeriodStatus).
    const quarterly = useMemo(() => {
        if (
            rosterRes?.status !== "success" ||
            finPeriodsRes?.status !== "success" ||
            latestApproverRes?.status !== "success" ||
            unapprovedPeriodsRes?.status !== "success"
        ) {
            return null;
        }
        return buildQuarterly(
            quarter,
            rowsToRecords(rosterRes.table),
            rowsToRecords(finPeriodsRes.table),
            rowsToRecords(latestApproverRes.table),
            rowsToRecords(unapprovedPeriodsRes.table),
            positionRows,
        );
    }, [rosterRes, finPeriodsRes, latestApproverRes, unapprovedPeriodsRes, positionRows, quarter]);

    // Reuses the overdue roster for deal names, responsible person and flags.
    const addOns = useMemo(() => {
        if (addOnCoverageRes?.status !== "success" || rosterRes?.status !== "success") return null;
        return buildAddOns(rowsToRecords(addOnCoverageRes.table), rowsToRecords(rosterRes.table), positionRows);
    }, [addOnCoverageRes, rosterRes, positionRows]);

    return { isLoading, error, anomalies, companyFlags, overdue, quarterly, addOns, quarterOptions, quarter, setQuarter, refetch };
}
