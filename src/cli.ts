#!/usr/bin/env node
import { parseArgs } from "node:util";
import { monthlyCapacity, renderCapacity } from "./capacity.ts";
import { report } from "./formats/report.ts";
import { simple } from "./formats/simple.ts";
import { softwaretechnik } from "./formats/softwaretechnik.ts";
import { loadFileHours, loadVaultHours } from "./todo.ts";
import { readInvoiceConfig } from "./invoice/config.ts";
import { writeInvoice } from "./invoice/index.ts";
import type { FormatOptions, HoursDocument } from "./types.ts";

const usage = `Usage:
  hours export <format> [options]
  hours capacity [options]
  hours invoice [options]
Formats:
  report, stats                 grouped month/week/day report
  softwaretechnik, st-yaml      Softwaretechnik YAML records
  simple                        canonical entry lines

Input:
  -i, --input <path>            external file to parse (default: project.hours)
      --vault <reference>       hours file in the configured Todo vault
  -t, --interval <YYYY-MM>      include one month only

Invoice:
      --number <value>           invoice number (default: next month's first day)
      --date <YYYY-MM-DD>        issue date (default: today)
      --rate <rate[/basis]>      override @rate; e.g. 135/hour or 850/day
      --description <text>      invoiced service (default: interval in German)
      --output <path.pdf>       new PDF to create; existing files are refused
      --config <path>           invoice and hours-per-day configuration

Options:
  -h, --help                    show this help`;

type Formatter = (document: HoursDocument, options: FormatOptions) => string;
const formats: Readonly<Record<string, Formatter>> = {
  report,
  stats: report,
  softwaretechnik,
  "st-yaml": softwaretechnik,
  simple,
};

const required = (value: string | undefined, option: string): string => {
  if (value === undefined) throw new Error(`${option} is required for invoices`);
  return value;
};

const main = async (): Promise<void> => {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    strict: true,
    options: {
      input: { type: "string", short: "i" },
      vault: { type: "string" },
      interval: { type: "string", short: "t" },
      number: { type: "string" },
      date: { type: "string" },
      rate: { type: "string" },
      description: { type: "string" },
      output: { type: "string" },
      config: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help === true) {
    console.log(usage);
    return;
  }
  if (values.input !== undefined && values.vault !== undefined)
    throw new Error("choose either --input or --vault, not both");
  if (values.interval !== undefined && !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(values.interval))
    throw new Error(`interval must use YYYY-MM, not "${values.interval}"`);

  const loadDocument = async (): Promise<HoursDocument> =>
    values.vault === undefined
      ? loadFileHours(values.input ?? "project.hours")
      : loadVaultHours(values.vault);

  if (positionals[0] === "capacity" && positionals.length === 1) {
    const interval = values.interval ?? new Date().toISOString().slice(0, 7);
    const [document, config] = await Promise.all([
      loadDocument(),
      readInvoiceConfig(values.config),
    ]);
    const output = renderCapacity(
      monthlyCapacity(document, interval, config.hoursPerDay),
      process.stdout.isTTY === true,
    );
    process.stdout.write(`${output}\n`);
    return;
  }

  if (positionals[0] === "invoice" && positionals.length === 1) {
    const interval = required(values.interval, "--interval");
    const invoiceOutput = required(values.output, "--output");
    const document = await loadDocument();
    const output = await writeInvoice({
      document,
      interval,
      ...(values.number === undefined ? {} : { number: values.number }),
      ...(values.date === undefined ? {} : { issueDate: values.date }),
      ...(values.rate === undefined ? {} : { rate: values.rate }),
      ...(values.description === undefined ? {} : { description: values.description }),
      output: invoiceOutput,
      ...(values.config === undefined ? {} : { config: values.config }),
    });
    console.log(`Created ${output}`);
    return;
  }

  if (positionals[0] !== "export" || positionals.length !== 2) throw new Error(usage);
  const formatName = positionals[1] ?? "";
  const formatter = formats[formatName];
  if (formatter === undefined)
    throw new Error(`unknown format "${formatName}"; choose ${Object.keys(formats).join(", ")}`);
  const document = await loadDocument();
  const output = formatter(document, {
    ...(values.interval === undefined ? {} : { interval: values.interval }),
    color: process.stdout.isTTY === true,
  });
  if (output !== "") process.stdout.write(`${output}\n`);
};

try {
  await main();
} catch (error) {
  console.error(`hours: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
