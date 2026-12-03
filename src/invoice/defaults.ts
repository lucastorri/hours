import type { InvoiceModel } from "./model.ts";

export type InvoiceDefaults = {
  readonly number: string;
  readonly issueDate: string;
  readonly description: string;
};

const germanMonths = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;


const filenamePart = (value: string): string => {
  const slug = value
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .replaceAll("ß", "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (slug === "") throw new Error(`cannot use "${value}" in an invoice filename`);
  return slug;
};

export const invoiceDefaults = (
  interval: string,
  today = new Date().toISOString().slice(0, 10),
): InvoiceDefaults => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(interval);
  if (match === null) throw new Error(`interval must use YYYY-MM, not "${interval}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const number = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const monthName = germanMonths[month - 1];
  if (monthName === undefined) throw new Error(`invalid invoice interval: ${interval}`);

  return {
    number,
    issueDate: today,
    description: `Softwareentwicklung im ${monthName} ${year}`,
  };
};

export const invoiceFileName = (invoice: InvoiceModel, fallbackClient: string): string => {
  const interval = invoice.serviceStart.slice(0, 7);
  const client = filenamePart(invoice.client ?? fallbackClient);
  const project = invoice.project === undefined ? [] : [filenamePart(invoice.project)];
  return [
    invoice.issueDate,
    filenamePart(invoice.number),
    client,
    ...project,
    interval,
  ].join("-") + ".pdf";
};
