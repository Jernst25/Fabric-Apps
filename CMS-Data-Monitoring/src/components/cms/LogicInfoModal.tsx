import { useEffect } from "react";
import { X } from "lucide-react";

/**
 * Plain-language summary of the rules implemented in lib/cms/overdue.ts.
 * Kept next to the numbers it explains so the two stay in sync — if the
 * thresholds, event handling, or window bounds there change, update this too.
 */
function Rule({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-xs sm:gap-s">
            <span className="text-200 font-semibold uppercase tracking-wide text-muted-foreground pt-xxs">
                {label}
            </span>
            <span className="text-300 text-foreground">{children}</span>
        </div>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="space-y-m">
            <h3 className="text-400 font-semibold text-foreground">{title}</h3>
            <div className="space-y-m">{children}</div>
        </section>
    );
}

export function LogicInfoModal({ onClose }: { onClose: () => void }) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[color:var(--color-overlay)]/50 p-l"
            onClick={(e) => e.target === e.currentTarget && onClose()}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="logic-info-title"
                className="w-full max-w-[720px] max-h-[85vh] overflow-auto rounded-sm bg-card border border-border shadow-xl"
            >
                <div className="flex items-center justify-between px-xl py-l border-b border-border bg-primary text-primary-foreground rounded-t-sm">
                    <div>
                        <div className="text-200 uppercase tracking-wide opacity-80">Reference</div>
                        <div id="logic-info-title" className="text-500 font-semibold">
                            How these numbers are calculated
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="rounded-sm p-xs hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
                    >
                        <X className="icon-size-300" />
                    </button>
                </div>

                <div className="p-xl space-y-xl">
                    <Section title="Data Source">
                        <Rule label="Financials">
                            Every financial statement figure in this app comes from one table,{" "}
                            <strong>vw_financials_ApprovedUnapproved</strong> in the CMS Data - SQL - Dataflow semantic
                            model. It reads the IVP Deal Platform view live, so it carries every month and full-precision
                            values, with nothing filtered out in between.
                        </Rule>
                        <Rule label="Matching to deals">
                            The view has no Deal SRM ID, so statements are matched to deals on{" "}
                            <strong>Entity ID</strong> through the Deal Blotter.
                        </Rule>
                        <Rule label="Approval">
                            Overdue Financials and Financials Status by Fund read both approved and unapproved
                            statements, since they need both to tell Not Loaded from Not Approved. Add-Ons Monitoring
                            and the Data Anomaly Board count <strong>approved statements only</strong>.
                        </Rule>
                    </Section>

                    <Section title="Overdue Financials">
                        <Rule label="Deals in scope">
                            All <strong>Unrealized</strong> deals, plus <strong>Realized</strong> deals that have a
                            Last Expected Financials Date. Deals marked Exclude From Reporting are still reconciled
                            and shown, just badged “Excluded”.
                        </Rule>
                        <Rule label="Reporting cadence">
                            Monthly or Quarterly, taken from the most recently approved filing. If a deal switched
                            cadence, earlier periods are graded against the cadence in force at the time.
                        </Rule>
                        <Rule label="Grace period">
                            A period is not overdue until its period end, plus the deal’s delay days, plus a 15-day
                            buffer, have all passed. Which delay applies depends on the period:{" "}
                            <strong>December</strong> uses Yearly Delay Days for every deal;{" "}
                            <strong>March, June and September</strong> use Quarterly Delay Days, including for Monthly
                            deals; other months use Monthly Delay Days. A blank delay defaults to 30 monthly / 45
                            quarterly, and a blank yearly delay falls back to the quarterly one.
                        </Rule>
                        <Rule label="Period window">
                            Starts at the First Expected Financials Date; if unset, the period same as or after At Close; if
                            neither, the earliest filing on record. Each deal line shows its First and Last Expected
                            Financials Dates. Ends at the most recent period past its grace,
                            capped at the Last Expected Financials Date for Realized deals. Limited to the last 12
                            periods.
                        </Rule>
                        <Rule label="Not Loaded">
                            An expected period with no statement filed at all. Attributed to the last named deal
                            professional, falling back to the last name in the deal team.
                        </Rule>
                        <Rule label="Not Approved">
                            A statement was filed but never approved. Attributed to the most recent approver on
                            record. At Close statements are flagged as soon as they are unapproved, with no grace
                            period, since they are a one-time closing deliverable rather than a recurring filing.
                        </Rule>
                        <Rule label="Filing types">
                            <strong>Periodic</strong> and <strong>At Exit</strong> statements satisfy their period.{" "}
                            <strong>At Close</strong> anchors the start of the window but does not satisfy a period
                            itself: when At Close falls on a period-end, that period still needs its own Periodic
                            statement. <strong>Add-on</strong> and{" "}
                            <strong>Legacy At Close</strong> records are ignored everywhere: they are supplemental or
                            superseded entries, not a company’s recurring reporting.
                        </Rule>
                    </Section>

                    <Section title="No Financials">
                        <Rule label="What it means">
                            An Unrealized deal without a fully approved <strong>At Close</strong> statement. Every deal
                            needs one, so the check looks for that period specifically rather than for any filing.
                            Shown as <strong>No At Close</strong> when none is loaded, or{" "}
                            <strong>At Close Not Approved</strong> when any At Close row is unapproved. That includes a
                            reloaded At Close: the view keeps the earlier approved version alongside the new unapproved
                            one, and the reload needs approval again. These are also counted under Not Approved.
                        </Rule>
                        <Rule label="Grace period">
                            A deal appears only once <strong>5 calendar days</strong> have passed since its At Close
                            date. Inside that window it is too new to have reported, not late, so it is held back
                            from the table entirely rather than shown and explained away. A deal with no At Close
                            date on record is shown, since there is no window to measure it against and an unknown
                            date should not quietly drop a deal off the review list.
                        </Rule>
                        <Rule label="At Close date">
                            Taken from the cashflows At Close table, matched to the deal on Investment Deal Full
                            Code. This is the deal’s closing date, not the Deal Blotter’s At Close column, which
                            tracks a different concept and is blank for the newest deals — precisely the ones the
                            grace period has to grade.
                        </Rule>
                        <Rule label="Why it is separate">
                            A missing At Close is not a missed recurring period, so it cannot be counted as a number
                            of overdue periods. These deals are listed on their own rather than folded into the
                            overdue totals.
                        </Rule>
                        <Rule label="In the KPIs">
                            <strong>New Deals with No Financials</strong> counts the rows in this table. They are also
                            shown beneath <strong>Deals Impacted</strong> as “+ N with no financials”, added
                            alongside that figure rather than into it, since they carry no overdue periods. Both
                            counts follow the page filters on either tab. Because this bucket carries no period or
                            region data and is always Unrealized, a Period, Region, or Realized filter empties it
                            rather than narrowing it.
                        </Rule>
                        <Rule label="Not included">
                            Realized deals. A realized deal with no Last Expected Financials Date is out of scope
                            entirely, and one that has already reported is handled by the overdue rules above.
                        </Rule>
                    </Section>

                    <Section title="Closed Deals Not Yet Reporting">
                        <Rule label="What it means">
                            An Unrealized deal that has closed but whose first statement is not yet due: today falls
                            between its At Close date and its <strong>First Expected Financials Date</strong> plus
                            that period’s delay days plus the 15-day buffer (same delay rules as above). It shows PRG
                            which active deals are not receiving financials yet, and that this is expected.
                        </Rule>
                        <Rule label="Due date">
                            Measured from the end of the period containing the First Expected date, the same point
                            the Overdue rules start grading from, so a deal leaves this table on the day its first
                            period would become overdue. Cadence comes from the deal’s filings; a deal with none yet
                            is assumed Quarterly and marked “(assumed)”.
                        </Rule>
                        <Rule label="Not included">
                            Deals with no First Expected Financials Date on the Deal Blotter, deals whose At Close
                            date is still in the future, and Realized deals. This table is informational: it does
                            not feed any KPI.
                        </Rule>
                    </Section>

                    <Section title="Financials Status by Fund">
                        <Rule label="What it shows">
                            Every deal expected to report for one quarter-end, with its status for that quarter and
                            the funds that hold it.
                        </Rule>
                        <Rule label="Same rules as Overdue">
                            Uses the same data and rules as Overdue Financials: the same deals in scope, cadence,
                            period window, filing types and responsible people. A deal appears for a quarter only when
                            that quarter-end falls inside its period window. Monthly deals are graded on the quarter's
                            last month-end.
                        </Rule>
                        <Rule label="No grace period">
                            The one difference from Overdue Financials: a quarter is due as soon as it ends. A statement
                            not yet filed shows as Not Loaded even while the Overdue tab still considers it within its
                            grace period, so the most recent quarter fills in over the weeks after it closes.
                        </Rule>
                        <Rule label="Status">
                            <strong>Approved</strong> when an approved Periodic or At Exit statement is filed for the
                            quarter-end. <strong>Not Approved</strong> when one is filed but not yet approved, or the
                            deal's At Close statement on that date is unapproved. <strong>Not Loaded</strong> when no
                            Periodic or At Exit statement is filed; an At Close statement alone does not count. If a
                            deal qualifies for more than one, Not Loaded takes precedence over Not Approved.
                        </Rule>
                        <Rule label="Who it goes to">
                            Not Loaded deals are listed under the last named deal professional, falling back to the
                            last name in the deal team. Not Approved deals are listed under the most recent approver
                            on record.
                        </Rule>
                        <Rule label="Quarters">
                            The four most recent completed quarter-ends, rolling forward automatically. Four keeps
                            every option inside the 12-period window for monthly deals.
                        </Rule>
                        <Rule label="Funds">
                            Funds come from the Position Table, counting only funded positions of Unrealized deals,
                            so Realized deals show no funds and do not count toward Funds Affected. Each deal's funds
                            are collapsed under its row and expand on click.
                        </Rule>
                        <Rule label="In the KPIs">
                            <strong>Deals in Quarter</strong> counts every deal expected to report for the quarter,
                            with how many are approved. <strong>Not Loaded</strong> and{" "}
                            <strong>Not Approved</strong> count the deals listed below them.{" "}
                            <strong>Funds Affected</strong> counts the distinct funds holding at least one Not Loaded
                            or Not Approved deal; a fund counts once however many of its deals are outstanding. All
                            follow the page filters, and clicking Not Loaded or Not Approved shows only that list.
                        </Rule>
                        <Rule label="Not included">
                            Deals with no financials loaded at all: they have no period window, so they appear only in
                            the New Deals with No Financials list on the Overdue tab.
                        </Rule>
                    </Section>

                    <Section title="Add-Ons Monitoring">
                        <Rule label="What it tracks">
                            Every add-on date recorded for a deal in the AAA-AddOnDate table. A deal held across several
                            funds appears once per add-on date, with its funds listed together.
                        </Rule>
                        <Rule label="The check">
                            Each add-on date should have at least one Financials record and at least one Capital
                            Structure record for the same deal whose <strong>Model Date</strong> equals the add-on date.
                            Only approved Financials with the <strong>Add On</strong> event count; a Periodic or At Close
                            statement on the same date does not, and neither does an unapproved add-on statement.
                            Capital Structure carries no add-on event type or approval state, so a record of any type
                            counts there.
                        </Rule>
                        <Rule label="Matching">
                            Financials are matched to the add-on's deal on Entity ID through the Deal Blotter; Capital
                            Structure is matched on Deal SRM ID. Add-on statements are counted in any month, not only
                            at quarter-ends.
                        </Rule>
                        <Rule label="Status">
                            <strong>Missing Financials</strong> or <strong>Missing Capital Structure</strong> when one
                            side has no matching record, <strong>Missing Both</strong> when neither does, and
                            {" "}<strong>Complete</strong> otherwise. Complete add-ons are hidden unless Show Complete
                            is on.
                        </Rule>
                        <Rule label="In the KPIs">
                            Missing Financials and Missing Capital Structure each include add-ons missing both, so the
                            two can overlap. All counts follow the page filters.
                        </Rule>
                        <Rule label="Not included">
                            No grace period is applied: an add-on is flagged from its add-on date. Days Since shows how
                            long it has been outstanding.
                        </Rule>
                    </Section>

                    <Section title="Data Anomaly Board">
                        <Rule label="Status">This tab is under development; its rules may still change.</Rule>
                        <Rule label="Financials used">
                            Approved statements only, for eight metrics: TTM Adj EBITDA, TTM WH Adj EBITDA, Revenue, Net
                            Leverage At Face, Net Leverage Through Class At Face, Interest Coverage, FCCR and EV
                            Multiple. The trend rules run on each company's Quarterly series; the At Close comparison
                            uses At Close values of either cadence. Add-on and Legacy At Close records are ignored, as
                            on the Overdue tab.
                        </Rule>
                        <Rule label="Precision">
                            Values are compared at the full precision stored in the source, so a figure right at a
                            threshold is judged on its exact value.
                        </Rule>
                        <Rule label="New Deal Missing Financials">
                            A Deal Blotter deal whose Entity ID has no approved statement in the financials table,
                            unless it is marked Exclude From Reporting.
                        </Rule>
                    </Section>
                </div>

                <div className="flex items-center justify-end px-xl py-l border-t border-border">
                    <button
                        onClick={onClose}
                        className="rounded-sm bg-primary text-primary-foreground px-l py-s text-300 font-medium hover:opacity-90"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}
