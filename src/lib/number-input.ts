export interface NumberParseOptions {
  integer?: boolean;
  min?: number;
  max?: number;
}

const COMPLETE_FLOAT_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const COMMIT_FLOAT_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const COMPLETE_INT_RE = /^[+-]?\d+$/;

function normalizeZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Parses a numeric string while the user is actively typing.
 * Returns `null` for empty/incomplete tokens (such as `"-"`, `"-0"`, `"-0."`,
 * `"1e-"`, or out-of-range intermediates) so the input is never clobbered mid-edit.
 */
export function parseLiveNumber(
  raw: string,
  opts: NumberParseOptions = {}
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (opts.integer) {
    if (!COMPLETE_INT_RE.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed)) return null;
    // Let the user finish typing a negative integer if they started with "-0"
    if (trimmed.startsWith("-") && parsed === 0) return null;
    const normalized = normalizeZero(parsed);
    if (opts.min !== undefined && normalized < opts.min) return null;
    if (opts.max !== undefined && normalized > opts.max) return null;
    return normalized;
  }

  if (!COMPLETE_FLOAT_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  // Avoid snapping to 0 while typing negative decimals like "-0", "-0.0" -> "-0.05"
  if (trimmed.startsWith("-") && parsed === 0) return null;
  const normalized = normalizeZero(parsed);
  if (opts.min !== undefined && normalized < opts.min) return null;
  if (opts.max !== undefined && normalized > opts.max) return null;
  return normalized;
}

/**
 * Parses and clamps a numeric string when committing (on blur or Enter).
 * Returns `null` if the string is empty or not a valid finite number.
 */
export function parseCommittedNumber(
  raw: string,
  opts: NumberParseOptions = {}
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (!COMMIT_FLOAT_RE.test(trimmed)) return null;
  let parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;

  if (opts.integer) {
    parsed = Math.round(parsed);
    if (!Number.isSafeInteger(parsed)) return null;
  }

  if (opts.min !== undefined && parsed < opts.min) {
    parsed = opts.min;
  }
  if (opts.max !== undefined && parsed > opts.max) {
    parsed = opts.max;
  }

  return normalizeZero(parsed);
}
