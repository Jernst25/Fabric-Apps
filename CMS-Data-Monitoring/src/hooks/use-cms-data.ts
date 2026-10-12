import { useMemo, useState } from "react";
import { anomalyFinancials, anomalyCovenants, anomalyDealBlotter, anomalySecMaster } from "@/queries/anomaly";
import {
    overdueRoster,
    overdueFinancialsPeriods,
    overdueLatestApprover,
    overdueUnapprovedPeriods,
} from "@/queries/overdue";
import {
    quarterlyDealBlotterUnrealized,
    quarterlyFinancialsApproval,
    quarterlyUnapprovedFinancials,
    quarterlyPositionTable,
} from "@/queries/quarterly";
import { addOnCoverage } from "@/queries/addons";
import { useSequentialQueries } from "./use-sequential-queries";
import { rowsToRecords } from "@/lib/dax";
import { buildCompanyFlags, detectAnomalies, type Anomaly, type CompanyFlags } from "@/lib/cms/anomaly-rules";
import { buildOverdue, type OverdueResult } from "@/lib/cms/overdue";
import { buildQuarterly, DEFAULT_QUARTER_INDEX, type QuarterlyResult } from "@/lib/cms/quarterly";
import { buildAddOns, type AddOnsResult } from "@/lib/cms/addons";

export interface CmsData {
    isLoading: boolean;
    error: Error | undefined;
    anomalies: Anomaly[] | null;
    companyFlags: Map<string, CompanyFlags>;
    overdue: OverdueResult | null;
    quarterly: QuarterlyResult | null;
    addOns: AddOnsResult | null;
    quarterIndex: number;
    setQuarterIndex: (i: number) => void;
    refetch: () => Promise<void>;
}

/**
 * Fetches every DAX query backing the CMS tabs, in sequence (the semantic
 * model times out under concurrent query load), and derives the anomaly,
 * overdue, quarterly and add-on view models used by the tabs and the
 * Executive Snapshot banner.
 */
export function useCmsData(): CmsData {
    const [quarterIndex, setQuarterIndex] = useState(DEFAULT_QUARTER_INDEX);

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
            quarterlyDealBlotterUnrealized(),
            quarterlyFinancialsApproval(),
            quarterlyUnapprovedFinancials(),
            quarterlyPositionTable(),
            addOnCoverage(),
        ],
        [],
    );
    const { results, isLoading, error, refetch } = useSequentialQueries(specs);

    const [
        finRes, covRes, blotRes, secRes,
        rosterRes, finPeriodsRes, latestApproverRes, unapprovedPeriodsRes,
        qBlotterRes, qApprovalRes, qUnapprovedRes, qPositionRes,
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

    const quarterly = useMemo(() => {
        if (qBlotterRes?.status !== "success" || qApprovalRes?.status !== "success" || qUnapprovedRes?.status !== "success") {
            return null;
        }
        return buildQuarterly(
            quarterIndex,
            rowsToRecords(qBlotterRes.table),
            rowsToRecords(qApprovalRes.table),
            rowsToRecords(qUnapprovedRes.table),
            positionRows,
        );
    }, [qBlotterRes, qApprovalRes, qUnapprovedRes, positionRows, quarterIndex]);

    // Reuses the overdue roster for deal names, responsible person and flags.
    const addOns = useMemo(() => {
        if (addOnCoverageRes?.status !== "success" || rosterRes?.status !== "success") return null;
        return buildAddOns(rowsToRecords(addOnCoverageRes.table), rowsToRecords(rosterRes.table), positionRows);
    }, [addOnCoverageRes, rosterRes, positionRows]);

    return { isLoading, error, anomalies, companyFlags, overdue, quarterly, addOns, quarterIndex, setQuarterIndex, refetch };
}
