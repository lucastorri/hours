import { mkdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { HoursDocument } from "../types.ts";
import { readInvoiceConfig } from "./config.ts";
import { invoiceDefaults, invoiceFileName } from "./defaults.ts";
import { createInvoiceModel } from "./model.ts";
import { createInvoicePdf } from "./pdf.ts";

export type WriteInvoiceOptions = {
  readonly document: HoursDocument;
  readonly interval: string;
  readonly number?: string;
  readonly issueDate?: string;
  readonly rate?: string;
  readonly description?: string;
  readonly output?: string;
  readonly config?: string;
};

const expandHome = (value: string): string => {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return value;
};

const resolveOutput = async (target: string, filename: string): Promise<string> => {
  const resolved = path.resolve(expandHome(target));
  try {
    const metadata = await stat(resolved);
    if (metadata.isDirectory()) return path.join(resolved, filename);
    if (path.extname(resolved).toLowerCase() === ".pdf") return resolved;
    throw new Error(`invoice output is neither a directory nor a PDF file: ${resolved}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const extension = path.extname(resolved).toLowerCase();
  if (extension === ".pdf") return resolved;
  if (extension !== "")
    throw new Error(`invoice output must be a PDF file or directory, not "${target}"`);
  await mkdir(resolved, { recursive: true, mode: 0o700 });
  return path.join(resolved, filename);
};

export const writeInvoice = async (options: WriteInvoiceOptions): Promise<string> => {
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
  const outputTarget = options.output ?? config.outputDirectory;
  if (outputTarget === undefined)
    throw new Error("invoice output is required; pass --output or set invoice config.outputDirectory");
  const pdf = await createInvoicePdf(config, invoice);
  const output = await resolveOutput(
    outputTarget,
    invoiceFileName(invoice, config.buyer.name),
  );
  try {
    await writeFile(output, pdf, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(`refusing to overwrite existing invoice: ${output}`);
    throw error;
  }
  return output;
};
