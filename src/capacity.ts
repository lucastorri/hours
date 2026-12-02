import { Decimal } from "decimal.js";
import { directiveValue, entriesInInterval, type HoursDocument } from "./types.ts";

export type MonthlyCapacity = {
  readonly interval: string;
  readonly startDate: string;
  readonly weekdays: number;
  readonly hoursPerDay: number;
  readonly allowedHours: number;
  readonly recordedHours: number;
  readonly balanceHours: number;
};

const canonicalDate = (value: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error(`@start must use YYYY-MM-DD, not "${value}"`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value)
    throw new Error(`@start must be an existing YYYY-MM-DD day, not "${value}"`);
  return value;
};

const monthBounds = (interval: string): readonly [start: string, end: string] => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(interval);
  if (match === null) throw new Error(`interval must use YYYY-MM, not "${interval}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const finalDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [`${interval}-01`, `${interval}-${String(finalDay).padStart(2, "0")}`];
};

const weekdayCount = (start: string, end: string): number => {
  if (start > end) return 0;
  const cursor = new Date(`${start}T00:00:00Z`);
  const final = new Date(`${end}T00:00:00Z`);
  let count = 0;
  while (cursor <= final) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
};

export const monthlyCapacity = (
  document: HoursDocument,
  interval: string,
  hoursPerDay: number,
): MonthlyCapacity => {
  if (!Number.isFinite(hoursPerDay) || hoursPerDay <= 0)
    throw new Error("hoursPerDay must be a number greater than 0");
  const [monthStart, monthEnd] = monthBounds(interval);
  const configuredStart = directiveValue(document, "start");
  const projectStart = configuredStart === undefined ? monthStart : canonicalDate(configuredStart);
  const effectiveStart = projectStart > monthStart ? projectStart : monthStart;
  const weekdays = weekdayCount(effectiveStart, monthEnd);
  const allowed = new Decimal(String(hoursPerDay)).mul(weekdays);
  const recorded = entriesInInterval(document, interval).reduce(
    (sum, entry) => sum.plus(new Decimal(String(entry.hours))),
    new Decimal(0),
  );
  const balance = allowed.minus(recorded);

  return {
    interval,
    startDate: projectStart,
    weekdays,
    hoursPerDay,
    allowedHours: allowed.toNumber(),
    recordedHours: recorded.toNumber(),
    balanceHours: balance.toNumber(),
  };
};

const style = (enabled: boolean, code: number, value: string): string =>
  enabled ? `\u001b[${code}m${value}\u001b[39m` : value;

const formattedHours = (hours: number): string => new Decimal(String(hours)).toDecimalPlaces(4).toString();

export const renderCapacity = (capacity: MonthlyCapacity, color: boolean): string => {
  if (capacity.balanceHours < 0) {
    const message = `You have ${formattedHours(-capacity.balanceHours)} extra hours.`;
    return style(color, 31, message);
  }
  const message = `You can add ${formattedHours(capacity.balanceHours)} extra hours.`;
  return style(color, 32, message);
};
