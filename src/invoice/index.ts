import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { HoursDocument } from "../types.ts";
import { readInvoiceConfig } from "./config.ts";
import { invoiceDefaults } from "./defaults.ts";
import { createInvoiceModel } from "./model.ts";
import { createInvoicePdf } from "./pdf.ts";

export type WriteInvoiceOptions = {
  readonly document: HoursDocument;
  readonly interval: string;
  readonly number?: string;
  readonly issueDate?: string;
  readonly rate?: string;
  readonly description?: string;
  readonly output: string;
  readonly config?: string;
};

export const writeInvoice = async (options: WriteInvoiceOptions): Promise<string> => {
  if (path.extname(options.output).toLowerCase() !== ".pdf")
    throw new Error(`invoice output must end in .pdf, not "${options.output}"`);
  const config = await readInvoiceConfig(options.config);
  const defaults = invoiceDefaults(options.interval);
  const invoice = createInvoiceModel(
    {
      document: options.document,
      interval: options.interval,
      number: options.number ?? defaults.number,
      issueDate: options.issueDate ?? defaults.issueDate,
      ...(options.rate === undefined ? {} : { rate: options.rate }),
      description: options.description ?? defaults.description,
    },
    config,
  );
  const pdf = await createInvoicePdf(config, invoice);
  const output = path.resolve(options.output);
  try {
    await writeFile(output, pdf, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(`refusing to overwrite existing invoice: ${output}`);
    throw error;
  }
  return output;
};
