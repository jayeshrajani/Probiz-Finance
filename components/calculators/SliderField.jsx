"use client";

import { useId, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// Shows the formatted value; on focus it becomes a plain number field, committed (clamped) on blur or Enter.
export function EditableNumber({ value, onChange, min, max, step = 1, display, className, ...props }) {
  const [draft, setDraft] = useState(null);
  const cancelled = useRef(false);
  const decimals = (String(step).split(".")[1] || "").length;
  const text = draft ?? display;

  function commit(raw) {
    const n = parseFloat(raw);
    if (!cancelled.current && Number.isFinite(n)) {
      onChange(Number(Math.min(max, Math.max(min, n)).toFixed(decimals)));
    }
    cancelled.current = false;
    setDraft(null);
  }

  return (
    <input
      type="text"
      inputMode={decimals ? "decimal" : "numeric"}
      autoComplete="off"
      value={text}
      size={Math.max(3, text.length)}
      onFocus={(e) => {
        setDraft(String(value));
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
      }}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ""))}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className={cn(
        "cursor-text rounded-md bg-transparent px-1.5 text-right underline decoration-muted-foreground/40 decoration-dotted underline-offset-4 transition-colors outline-none hover:bg-secondary focus:bg-secondary focus:no-underline focus:ring-2 focus:ring-brand/30",
        className
      )}
      {...props}
    />
  );
}

// Labelled range slider with an editable number readout; both stay in sync.
// `inputMax` lets typed values go past the slider's end; the thumb then sits at max.
export default function SliderField({ label, value, onChange, min, max, inputMax = max, step = 1, format, suffix, className }) {
  const t = useT();
  const id = useId();
  const fill = `${Math.min(100, ((value - min) / (max - min)) * 100)}%`;

  return (
    <div className={cn("grid gap-2", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-sm text-muted-foreground">
          {t(label)}
        </label>
        <EditableNumber
          value={value}
          onChange={onChange}
          min={min}
          max={inputMax}
          step={step}
          display={`${format ? format(value) : value}${suffix || ""}`}
          aria-label={t(label)}
          className="-mr-1.5 text-[0.9375rem] font-semibold tabular-nums tracking-[-0.01em]"
        />
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${format ? format(value) : value}${suffix || ""}`}
        className="range"
        style={{ "--fill": fill }}
      />
    </div>
  );
}
