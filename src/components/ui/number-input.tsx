"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { parseCommittedNumber, parseLiveNumber } from "@/lib/number-input";

export interface NumberInputProps
  extends Omit<React.ComponentProps<"input">, "type" | "value" | "onChange" | "min" | "max"> {
  value: number;
  onValueChange: (value: number) => void;
  integer?: boolean;
  min?: number;
  max?: number;
}

function formatValue(v: number): string {
  return Number.isFinite(v) ? String(Object.is(v, -0) ? 0 : v) : "";
}

/**
 * Controlled numeric text input that preserves intermediate editing states
 * (such as "-", "-0.", ".5", "1e-", or empty string) so negative and decimal
 * values can be typed naturally without snapping back to 0.
 */
export function NumberInput({
  value,
  onValueChange,
  integer = false,
  min,
  max,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: NumberInputProps) {
  const [isFocused, setIsFocused] = React.useState(false);
  const [draft, setDraft] = React.useState(() => formatValue(value));
  const initialValueRef = React.useRef(value);
  const cancelledRef = React.useRef(false);

  const displayedValue = isFocused ? draft : formatValue(value);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    cancelledRef.current = false;
    initialValueRef.current = value;
    setDraft(formatValue(value));
    setIsFocused(true);
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setDraft(next);
    const parsed = parseLiveNumber(next, { integer, min, max });
    if (parsed !== null && !Object.is(parsed, value)) {
      onValueChange(parsed);
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      setIsFocused(false);
      onBlur?.(e);
      return;
    }

    const committed = parseCommittedNumber(draft, { integer, min, max });
    if (committed !== null && !Object.is(committed, value)) {
      onValueChange(committed);
    }
    setIsFocused(false);
    onBlur?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      cancelledRef.current = true;
      const initial = initialValueRef.current;
      if (!Object.is(initial, value)) {
        onValueChange(initial);
      }
      setDraft(formatValue(initial));
      setIsFocused(false);
      e.currentTarget.blur();
    }
    onKeyDown?.(e);
  };

  return (
    <Input
      type="text"
      inputMode={integer ? "numeric" : "decimal"}
      autoComplete="off"
      spellCheck={false}
      value={displayedValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      {...props}
    />
  );
}
