import { validate } from "@attestwire/en16931";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseInvoiceConfig } from "../src/invoice/config.ts";
import { invoiceDefaults, invoiceFileName } from "../src/invoice/defaults.ts";
import { createInvoiceModel } from "../src/invoice/model.ts";
import { createInvoicePdf } from "../src/invoice/pdf.ts";
import { writeInvoice } from "../src/invoice/index.ts";
import type { HoursDocument } from "../src/types.ts";

const configSource = {
  version: 1,
  reviewed: true,
  seller: {
    name: "Example Consultant",
    address: {
      line1: "Musterstraße 1",
      postalCode: "10115",
      city: "Berlin",
      country: "DE",
    },
    email: "consultant@example.com",
    phone: "+49 30 123456",
    taxRegistration: { value: "12/345/67890", scheme: "FC" },
    iban: "DE89370400440532013000",
    bic: "COBADEFFXXX",
  },
  buyer: {
    name: "Example Software GmbH",
    contact: "Example Contact",
    address: {
      line1: "Beispielweg 2",
      postalCode: "10555",
      city: "Berlin",
      country: "DE",
    },
    email: "invoices@example.com",
  },
  vatRate: 19,
  hoursPerDay: 8,
  dueDays: 10,
} as const;

const document: HoursDocument = {
  version: 1,
  source: { kind: "vault", path: "Work/Example.hours" },
  directives: [
    { line: 1, name: "start", value: "2026-11-09" },
    { line: 2, name: "client", value: "End Client" },
    { line: 3, name: "project", value: "Dispatching" },
    { line: 4, name: "rate", value: "135/hour" },
  ],
  entries: [
    { line: 5, date: "2026-11-10", hours: 80, description: "Implementation" },
    { line: 6, date: "2026-11-18", hours: 24.5, description: "Review" },
    { line: 7, date: "2026-12-01", hours: 8, description: "Next month" },
  ],
};

const invoiceConfig = parseInvoiceConfig(configSource);
const invoice = createInvoiceModel(
  {
    document,
    interval: "2026-11",
    number: "2026-12",
    issueDate: "2026-11-30",
    description: "Softwareentwicklung im November 2026",
  },
  invoiceConfig,
);

const dailyInvoice = createInvoiceModel(
  {
    document: {
      ...document,
      directives: [
        { line: 1, name: "start", value: "2026-11-09" },
        { line: 2, name: "rate", value: "1080/day" },
      ],
    },
    interval: "2026-11",
    number: "2026-12",
    issueDate: "2026-11-30",
    description: "Softwareentwicklung im November 2026",
  },
  invoiceConfig,
);

test("invoice calculation uses the selected month and rounds VAT to cents", () => {
  assert.deepEqual(
    {
      quantity: invoice.quantity,
      unit: invoice.unit,
      unitRate: invoice.unitRate,
      net: invoice.net,
      vat: invoice.vat,
      gross: invoice.gross,
      dueDate: invoice.dueDate,
      serviceStart: invoice.serviceStart,
      serviceEnd: invoice.serviceEnd,
    },
    {
      quantity: 104.5,
      unit: "hour",
      unitRate: 135,
      net: 14_107.5,
      vat: 2_680.43,
      gross: 16_787.93,
      dueDate: "2026-12-10",
      serviceStart: "2026-11-09",
      serviceEnd: "2026-11-30",
    },
  );
});

test("daily rates preserve the contractual unit and convert tracked hours explicitly", () => {
  assert.deepEqual(
    {
      quantity: dailyInvoice.quantity,
      unit: dailyInvoice.unit,
      unitRate: dailyInvoice.unitRate,
      net: dailyInvoice.net,
    },
    { quantity: 13.0625, unit: "day", unitRate: 1080, net: 14_107.5 },
  );
  const overridden = createInvoiceModel(
    {
      document: {
        ...document,
        directives: [{ line: 1, name: "rate", value: "1080/10" }],
      },
      interval: "2026-11",
      number: "2026-12",
      issueDate: "2026-11-30",
      description: "Softwareentwicklung im November 2026",
    },
    invoiceConfig,
  );
  assert.equal(overridden.quantity, 10.45);
});

test("invoice defaults follow the service month and cross year boundaries", () => {
  assert.deepEqual(invoiceDefaults("2026-11", "2026-12-03"), {
    number: "2026-12-01",
    issueDate: "2026-12-03",
    description: "Softwareentwicklung im November 2026",
  });
  assert.deepEqual(invoiceDefaults("2026-12", "2027-01-04"), {
    number: "2027-01-01",
    issueDate: "2027-01-04",
    description: "Softwareentwicklung im Dezember 2026",
  });
});

test("invoice filenames use the number, client, project, and interval", () => {
  assert.equal(
    invoiceFileName(invoice, "Fallback Client"),
    "2026-12-end-client-dispatching-2026-11.pdf",
  );
});

test("invoice output accepts directories and falls back to the configured directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "hours-invoice-output-"));
  try {
    const configPath = join(root, "invoice.json");
    const configuredDirectory = join(root, "configured");
    await writeFile(
      configPath,
      JSON.stringify({ ...configSource, outputDirectory: configuredDirectory }),
    );

    const configuredOutput = await writeInvoice({
      document,
      interval: "2026-11",
      issueDate: "2026-12-03",
      config: configPath,
    });
    assert.equal(
      configuredOutput,
      join(
        configuredDirectory,
        "2026-12-01-end-client-dispatching-2026-11.pdf",
      ),
    );
    assert.equal((await readFile(configuredOutput)).subarray(0, 5).toString("ascii"), "%PDF-");

    const explicitDirectory = join(root, "explicit");
    const explicitOutput = await writeInvoice({
      document,
      interval: "2026-11",
      issueDate: "2026-12-04",
      output: explicitDirectory,
      config: configPath,
    });
    assert.equal(
      explicitOutput,
      join(
        explicitDirectory,
        "2026-12-01-end-client-dispatching-2026-11.pdf",
      ),
    );

    const exactFile = join(root, "chosen-name.pdf");
    const exactOutput = await writeInvoice({
      document,
      interval: "2026-11",
      issueDate: "2026-12-05",
      output: exactFile,
      config: configPath,
    });
    assert.equal(exactOutput, exactFile);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("invoice config must be explicitly reviewed and rejects misspelled fields", () => {
  assert.throws(
    () => parseInvoiceConfig({ ...configSource, reviewed: false }),
    /reviewed must be true/,
  );
  assert.throws(
    () => parseInvoiceConfig({ ...configSource, vatRates: 19 }),
    /unknown field "vatRates"/,
  );
  assert.throws(
    () => parseInvoiceConfig({ ...configSource, hoursPerDay: 0 }),
    /hoursPerDay must be a number greater than 0/,
  );
});

test("invoice PDF contains an EN 16931-valid ZUGFeRD invoice", async () => {
  const pdf = await createInvoicePdf(invoiceConfig, dailyInvoice);
  assert.equal(Buffer.from(pdf.subarray(0, 5)).toString("ascii"), "%PDF-");

  const validation = validate(pdf, { profile: "facturx-en16931" });
  assert.equal(validation.valid, true, validation.errors.map((finding) => finding.message).join("\n"));
  assert.equal(validation.profile, "facturx-en16931");
  assert.equal(validation.invoice?.invoiceNumber, "2026-12");
  assert.notEqual(validation.container, null);
});
