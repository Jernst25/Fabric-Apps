import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface MultiSelectProps {
    options: { value: string; label: string }[];
    /** Selected values; empty means "all". */
    selected: string[];
    onChange: (selected: string[]) => void;
    /** Button text when nothing is selected, e.g. "All Periods". */
    allLabel: string;
    /** Plural noun for the "N selected" summary, e.g. "periods". */
    noun: string;
}

/**
 * Checkbox dropdown styled like the toolbar's native selects. An empty selection
 * means no filter, so the button reads `allLabel`.
 */
export function MultiSelect({ options, selected, onChange, allLabel, noun }: MultiSelectProps) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onPointer = (e: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        // The app runs inside the Fabric portal's iframe, so a click on the portal around
        // it never reaches this document; the window losing focus is the only signal.
        const onBlur = () => setOpen(false);
        document.addEventListener("mousedown", onPointer);
        document.addEventListener("keydown", onKey);
        window.addEventListener("blur", onBlur);
        return () => {
            document.removeEventListener("mousedown", onPointer);
            document.removeEventListener("keydown", onKey);
            window.removeEventListener("blur", onBlur);
        };
    }, [open]);

    const toggle = (value: string) =>
        onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);

    const summary =
        selected.length === 0
            ? allLabel
            : selected.length === 1
                ? options.find((o) => o.value === selected[0])?.label ?? selected[0]
                : `${selected.length} ${noun}`;

    return (
        <div ref={rootRef} className="relative">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={open}
                className={cn(
                    "inline-flex items-center gap-xs rounded-sm border border-input bg-card px-m py-xs text-200",
                    selected.length > 0 && "border-primary text-primary font-semibold",
                )}
            >
                {summary}
                <ChevronDown className={cn("icon-size-100 transition-transform", open && "rotate-180")} />
            </button>
            {open && (
                <div
                    role="listbox"
                    aria-multiselectable="true"
                    className="absolute left-0 top-full mt-xxs z-20 min-w-[180px] rounded-sm border border-border bg-card py-xs shadow-lg"
                >
                    <div className="flex items-center justify-between gap-m px-m pb-xs border-b border-border text-100">
                        <button
                            type="button"
                            onClick={() => onChange(options.map((o) => o.value))}
                            className="text-primary hover:underline"
                        >
                            Select all
                        </button>
                        <button
                            type="button"
                            onClick={() => onChange([])}
                            disabled={selected.length === 0}
                            className="text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
                        >
                            Clear
                        </button>
                    </div>
                    <div className="max-h-[280px] overflow-y-auto pt-xs">
                        {options.map((o) => (
                            <label
                                key={o.value}
                                role="option"
                                aria-selected={selected.includes(o.value)}
                                className="flex items-center gap-s px-m py-xxs text-200 cursor-pointer hover:bg-hover"
                            >
                                <input
                                    type="checkbox"
                                    checked={selected.includes(o.value)}
                                    onChange={() => toggle(o.value)}
                                    className="accent-[color:var(--color-primary)]"
                                />
                                {o.label}
                            </label>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
