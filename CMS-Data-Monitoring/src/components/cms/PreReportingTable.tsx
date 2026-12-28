import { ExternalLink } from "lucide-react";
import type { PreReportingDeal } from "@/lib/cms/overdue";
import { cmsUrl, formatIsoDate } from "@/lib/cms/utils";

/**
 * Active deals that have closed but are not yet due to report: between their At Close
 * date and their First Expected Financials due date. Helps PRG see which active deals
 * are not receiving financials yet, and why that is expected.
 */
export function PreReportingTable({ deals }: { deals: PreReportingDeal[] }) {
    if (deals.length === 0) return null;

    return (
        <div className="rounded-sm border border-border bg-card overflow-hidden">
            <div className="px-l py-m border-b border-border">
                <h3 className="text-400 font-semibold">Closed Deals Not Yet Reporting</h3>
                <p className="text-200 text-muted-foreground mt-xxs">
                    Active deals between their At Close date and their first statement’s due date (First Expected
                    Financials Date, plus that period’s delay days, plus 15). Not overdue: financials are not expected
                    yet. Only deals with a First Expected Financials Date on the blotter can be listed.
                </p>
            </div>
            <table className="w-full text-300">
                <thead>
                    <tr className="border-b border-border text-left text-200 uppercase tracking-wide text-muted-foreground">
                        <th className="px-l py-s font-semibold">Deal</th>
                        <th className="px-l py-s font-semibold">Deal SRM ID</th>
                        <th className="px-l py-s font-semibold">Responsible</th>
                        <th className="px-l py-s font-semibold">At Close Date</th>
                        <th className="px-l py-s font-semibold">First Expected</th>
                        <th className="px-l py-s font-semibold">Cadence</th>
                        <th className="px-l py-s font-semibold">First Due</th>
                        <th className="px-l py-s font-semibold text-right">Days Until Due</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {deals.map((d) => (
                        <tr key={d.dealSrmId} className="hover:bg-hover">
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
                                    {d.excluded && (
                                        <span className="text-200 rounded bg-[color:var(--color-sev-high-bg)] text-[color:var(--color-sev-high)] px-s py-xxs font-medium whitespace-nowrap">
                                            EXCLUDED
                                        </span>
                                    )}
                                    {d.troubledCredit && (
                                        <span className="text-200 rounded bg-[color:var(--color-sev-medium-bg)] text-[color:var(--color-sev-medium)] px-s py-xxs font-medium whitespace-nowrap">
                                            TROUBLED CREDIT
                                        </span>
                                    )}
                                    {d.swissHeld && (
                                        <span className="text-200 rounded bg-muted text-muted-foreground px-s py-xxs font-medium whitespace-nowrap">
                                            SWISS HELD
                                        </span>
                                    )}
                                </div>
                            </td>
                            <td className="px-l py-s text-muted-foreground">{d.dealSrmId}</td>
                            <td className="px-l py-s">{d.person}</td>
                            <td className="px-l py-s text-muted-foreground">{formatIsoDate(d.atCloseDate)}</td>
                            <td className="px-l py-s text-muted-foreground">{formatIsoDate(d.firstExpectedFinancialsDate)}</td>
                            <td
                                className="px-l py-s text-muted-foreground"
                                title={d.cadenceAssumed ? "No filings yet to read a cadence from; Quarterly assumed" : undefined}
                            >
                                {d.cadence}
                                {d.cadenceAssumed ? " (assumed)" : ""}
                            </td>
                            <td className="px-l py-s" title={`${d.graceDays} grace days, including the 15-day buffer`}>
                                {formatIsoDate(d.dueDate)}
                            </td>
                            <td className="px-l py-s text-right tabular-nums">{d.daysUntilDue}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
