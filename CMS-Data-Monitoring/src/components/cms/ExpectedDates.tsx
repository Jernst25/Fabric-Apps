import { formatIsoDate } from "@/lib/cms/utils";

/** First and Last Expected Financials Dates from the Deal Blotter, shown inline on a deal row. */
export function ExpectedDates({ first, last }: { first: string | null; last: string | null }) {
    return (
        <span
            className="text-100 text-muted-foreground whitespace-nowrap"
            title="First / Last Expected Financials Date (Deal Blotter)"
        >
            First exp. {formatIsoDate(first)} · Last exp. {formatIsoDate(last)}
        </span>
    );
}
