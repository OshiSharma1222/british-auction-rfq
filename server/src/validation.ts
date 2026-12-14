import { invalid, type FieldErrors } from './errors.js';

// Collects one message per field, then throws them together so the form can show all of them at once.
export class Checker {
  readonly errors: FieldErrors = {};

  constructor(private readonly body: Record<string, unknown>) {}

  fail(field: string, message: string) {
    this.errors[field] ??= message;
  }

  ok(field: string) {
    return !(field in this.errors);
  }

  text(field: string, label: string, maxLength: number): string {
    const value = this.body[field];
    if (typeof value !== 'string' || value.trim() === '') {
      this.fail(field, `${label} is required`);
      return '';
    }
    const trimmed = value.trim();
    if (trimmed.length > maxLength) this.fail(field, `${label} must be at most ${maxLength} characters`);
    return trimmed;
  }

  // An ISO 8601 date-time with a zone (what the browser sends from toISOString)
  dateTime(field: string, label: string): number {
    const value = this.body[field];
    const ms = typeof value === 'string' && /T.*(Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
    if (Number.isNaN(ms)) this.fail(field, `${label} must be a date and time`);
    return ms;
  }

  // A calendar date, YYYY-MM-DD
  date(field: string, label: string): string {
    const value = this.body[field];
    const valid =
      typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
    if (!valid) {
      this.fail(field, `${label} must be a date`);
      return '';
    }
    return value;
  }

  wholeNumber(field: string, label: string, min: number, max: number): number {
    const value = this.body[field];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      this.fail(field, `${label} must be a whole number from ${min} to ${max}`);
      return 0;
    }
    return value;
  }

  // A money amount with at most two decimals, returned in minor units
  money(field: string, label: string): number {
    const value = this.body[field];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      this.fail(field, `${label} must be zero or more`);
      return 0;
    }
    const minor = Math.round(value * 100);
    if (Math.abs(value * 100 - minor) > 1e-6) {
      this.fail(field, `${label} can have at most two decimals`);
      return 0;
    }
    if (minor > Number.MAX_SAFE_INTEGER / 10) {
      this.fail(field, `${label} is too large`);
      return 0;
    }
    return minor;
  }

  oneOf<T extends string>(field: string, label: string, options: readonly T[]): T {
    const value = this.body[field];
    if (typeof value !== 'string' || !options.includes(value as T)) {
      this.fail(field, `${label} must be one of ${options.join(', ')}`);
      return options[0] as T;
    }
    return value as T;
  }

  throwIfAny() {
    if (Object.keys(this.errors).length > 0) throw invalid(this.errors);
  }
}

export function asBody(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
