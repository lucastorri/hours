import { Decimal } from "decimal.js";
import { directiveValue, entriesInInterval, type HoursDocument } from "../types.ts";
import type { InvoiceConfig } from "./config.ts";

export type InvoiceUnit = "hour" | "day";

export type InvoiceModel = {
  readonly number: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly serviceStart: string;
  readonly serviceEnd: string;
  readonly description: string;
  readonly client?: string;
  readonly project?: string;
  readonly quantity: number;
  readonly unit: InvoiceUnit;
  readonly unitRate: number;
  readonly net: number;
  readonly vatRate: number;
  readonly vat: number;
  readonly gross: number;
};

export type InvoiceRequest = {
  readonly document: HoursDocument;
  readonly interval: string;
  readonly number: string;
  readonly issueDate: string;
  readonly rate?: string;
  readonly description: string;
};

const canonicalDate = (value: string, field: string): string => {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(value))
    throw new Error(`${field} must use YYYY-MM-DD, not "${value}"`);
  const date = new Date(`${value}T00:00:00Z`);
  if (date.toISOString().slice(0, 10) !== value) throw new Error(`${field} is not a calendar date: "${value}"`);
  return value;
};

const addDays = (value: string, days: number): string => {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const monthEnd = (interval: string): string => {
  const [yearText, monthText] = interval.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};

const oneLine = (value: string, field: string): string => {
  const trimmed = value.trim();
  if (trimmed === "") throw new Error(`${field} must not be empty`);
  if (/[\r\n]/.test(trimmed)) throw new Error(`${field} must be one line`);
  return trimmed;
};

type InvoiceRate =
  | { readonly unit: "hour"; readonly amount: Decimal }
  | { readonly unit: "day"; readonly amount: Decimal; readonly hoursPerDay: Decimal };

const positiveDecimal = (value: string, field: string): Decimal => {
  if (!/^\d+(?:\.\d{1,4})?$/.test(value))
    throw new Error(`${field} must be a positive decimal amount, not "${value}"`);
  const parsed = new Decimal(value);
  if (!parsed.isPositive()) throw new Error(`${field} must be greater than zero`);
  return parsed;
};

const invoiceRate = (request: InvoiceRequest, config: InvoiceConfig): InvoiceRate => {
  const configuredRate = directiveValue(request.document, "rate");
  const rateText = request.rate?.trim() ?? configuredRate?.trim();
  if (rateText === undefined) {
    throw new Error(
      "rate is required; add @rate=<amount>/hour, @rate=<daily-amount>/day, or pass --rate",
    );
  }

  const match =
    /^(\d+(?:\.\d{1,4})?)(?:\/(hour|day|\d+(?:\.\d{1,4})?))?$/.exec(rateText);
  if (match === null) {
    throw new Error(
      `rate must use <amount>/hour, <daily-amount>/day, or <daily-amount>/<hours-per-day>, not "${rateText}"`,
    );
  }
  const amount = positiveDecimal(match[1] ?? "", "rate");
  const basis = match[2];
  if (basis === undefined) {
    if (request.rate === undefined) {
      throw new Error(`@rate must include /hour, /day, or /<hours-per-day>, not "${rateText}"`);
    }
    return { unit: "hour", amount };
  }
  if (basis === "hour") return { unit: "hour", amount };
  if (basis === "day") {
    return {
      unit: "day",
      amount,
      hoursPerDay: new Decimal(String(config.hoursPerDay)),
    };
  }

  return {
    unit: "day",
    amount,
    hoursPerDay: positiveDecimal(basis, "rate hours per day"),
  };
};

export const createInvoiceModel = (
  request: InvoiceRequest,
  config: InvoiceConfig,
): InvoiceModel => {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(request.interval))
    throw new Error(`interval must use YYYY-MM, not "${request.interval}"`);
  const entries = entriesInInterval(request.document, request.interval);
  if (entries.length === 0) throw new Error(`no hours found in ${request.interval}`);

  const hours = entries.reduce(
    (sum, entry) => sum.plus(new Decimal(String(entry.hours))),
    new Decimal(0),
  );
  if (!hours.isPositive())
    throw new Error(`total hours in ${request.interval} must be greater than zero`);
  const rate = invoiceRate(request, config);
  const quantity = rate.unit === "hour" ? hours : hours.div(rate.hoursPerDay);
  const net = quantity.mul(rate.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const vat = net.mul(config.vatRate).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const gross = net.plus(vat);

  const issueDate = canonicalDate(request.issueDate, "date");
  const serviceEnd = monthEnd(request.interval);
  const intervalStart = `${request.interval}-01`;
  const configuredStart = directiveValue(request.document, "start");
  const projectStart =
    configuredStart === undefined ? intervalStart : canonicalDate(configuredStart, "@start");
  if (projectStart > serviceEnd)
    throw new Error(`@start ${projectStart} is after invoice interval ${request.interval}`);
  const serviceStart = projectStart > intervalStart ? projectStart : intervalStart;
  const client = directiveValue(request.document, "client");
  const project = directiveValue(request.document, "project");
  return {
    number: oneLine(request.number, "invoice number"),
    issueDate,
    dueDate: addDays(issueDate, config.dueDays),
    serviceStart,
    serviceEnd,
    description: oneLine(request.description, "description"),
    ...(client === undefined ? {} : { client }),
    ...(project === undefined ? {} : { project }),
    quantity: quantity.toNumber(),
    unit: rate.unit,
    unitRate: rate.amount.toNumber(),
    net: net.toNumber(),
    vatRate: config.vatRate,
    vat: vat.toNumber(),
    gross: gross.toNumber(),
  };
};
