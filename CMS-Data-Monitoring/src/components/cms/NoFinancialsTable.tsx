import { ExternalLink } from "lucide-react";
import type { NoFinancialsDeal } from "@/lib/cms/overdue";
import { cmsUrl, formatIsoDate } from "@/lib/cms/utils";

export function NoFinancialsTable({ deals }: { deals: NoFinancialsDeal[] }) {
    if (deals.length === 0) return null;

    return (
        <div className="rounded-sm border border-border bg-card overflow-hidden">
            <div className="px-l py-m border-b border-border">
                <h3 className="text-400 font-semibold">New Deals with No Financials</h3>
                <p className="text-200 text-muted-foreground mt-xxs">
                    Every active deal needs an approved At Close statement. Listed here when it has none loaded, or
                    when any At Close row is unapproved (including an At Close that was reloaded and needs approval
                    again, even if an earlier version was approved). Deals within 5 days of closing are held back as too new to have reported.
                </p>
            </div>
            <table className="w-full text-300">
                <thead>
                    <tr className="border-b border-border text-left text-200 uppercase tracking-wide text-muted-foreground">
                        <th className="px-l py-s font-semibold">Deal</th>
                        <th className="px-l py-s font-semibold">Deal SRM ID</th>
                        <th className="px-l py-s font-semibold">Responsible</th>
                        <th className="px-l py-s font-semibold">At Close Date</th>
                        <th className="px-l py-s font-semibold">Status</th>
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
                            <td className="px-l py-s">
                                <span
                                    className={
                                        d.atCloseStatus === "Pending Approval"
                                            ? "text-200 rounded bg-[color:var(--color-status-not-approved-bg)] text-[color:var(--color-status-not-approved)] px-s py-xxs font-medium whitespace-nowrap"
                                            : "text-200 rounded bg-muted px-s py-xxs font-medium whitespace-nowrap"
                                    }
                                >
                                    {d.atCloseStatus === "Pending Approval" ? "At Close Not Approved" : "No At Close"}
                                </span>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
