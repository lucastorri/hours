import { validate } from "@attestwire/en16931";
import {
  DocumentTypeCode,
  embedFacturX,
  Flavor,
  Profile,
  UnitCode,
  VatCategoryCode,
  type FacturXInvoiceInput,
} from "@stackforge-eu/factur-x";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import type { InvoiceAddress, InvoiceConfig, InvoiceParty } from "./config.ts";
import { srgb2014 } from "./icc.ts";
import type { InvoiceModel } from "./model.ts";

const regularFont = fileURLToPath(
  import.meta.resolve("@fontsource/inter/files/inter-latin-400-normal.woff"),
);
const semiboldFont = fileURLToPath(
  import.meta.resolve("@fontsource/inter/files/inter-latin-600-normal.woff"),
);

const currency = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const decimal = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat("de-DE", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const month = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const formatDate = (value: string): string => date.format(new Date(`${value}T00:00:00Z`));
const formatMonth = (value: string): string => month.format(new Date(`${value}T00:00:00Z`));
const formatIban = (value: string): string => value.match(/.{1,4}/g)?.join(" ") ?? value;

const addressLines = (address: InvoiceAddress): readonly string[] => [
  address.line1,
  ...(address.line2 === undefined ? [] : [address.line2]),
  ...(address.line3 === undefined ? [] : [address.line3]),
  `${address.postalCode} ${address.city}`,
  ...(address.country === "DE" ? [] : [address.country]),
];

const partyLines = (party: InvoiceParty): readonly string[] => [
  party.name,
  ...(party.contact === undefined ? [] : [party.contact]),
  ...addressLines(party.address),
];

const line = (document: PDFKit.PDFDocument, y: number): void => {
  document.moveTo(55, y).lineTo(540, y).lineWidth(0.6).strokeColor("#aeb4bd").stroke();
};

const renderBasePdf = async (config: InvoiceConfig, invoice: InvoiceModel): Promise<Uint8Array> => {
  const document = new PDFDocument({
    size: "A4",
    margins: { top: 50, right: 55, bottom: 45, left: 55 },
    pdfVersion: "1.7",
    tagged: true,
    info: {
      Title: `Rechnung ${invoice.number}`,
      Author: config.seller.name,
      Subject: invoice.description,
      Creator: "hours",
    },
  });
  document.registerFont("Inter", regularFont);
  document.registerFont("Inter Semibold", semiboldFont);
  document.font("Inter").fillColor("#17191c");

  const chunks: Buffer[] = [];
  const output = new Promise<Uint8Array>((resolve, reject) => {
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });

  document.font("Inter Semibold").fontSize(18).text(config.seller.name, 330, 54, {
    width: 210,
    align: "right",
  });
  document.font("Inter").fontSize(9).fillColor("#4e5560").text(
    [
      ...addressLines(config.seller.address),
      ...(config.seller.phone === undefined ? [] : [config.seller.phone]),
      config.seller.email,
    ].join("\n"),
    330,
    82,
    { width: 210, align: "right", lineGap: 2 },
  );

  document
    .font("Inter")
    .fontSize(7)
    .fillColor("#636b76")
    .text(
      `${config.seller.name} · ${config.seller.address.line1} · ${config.seller.address.postalCode} ${config.seller.address.city}`,
      55,
      144,
      { width: 250 },
    );
  document.font("Inter Semibold").fontSize(10).fillColor("#17191c").text(
    partyLines(config.buyer).join("\n"),
    55,
    162,
    { width: 250, lineGap: 3 },
  );

  document.font("Inter Semibold").fontSize(24).text(`Rechnung ${formatMonth(invoice.serviceStart)}`, 55, 252, {
    width: 485,
  });
  document.font("Inter").fontSize(9).fillColor("#4e5560");
  const metadata = [
    ["Rechnungsnummer", invoice.number],
    ["Rechnungsdatum", formatDate(invoice.issueDate)],
    ["Leistungszeitraum", `${formatDate(invoice.serviceStart)} – ${formatDate(invoice.serviceEnd)}`],
  ] as const;
  metadata.forEach(([label, value], index) => {
    const y = 298 + index * 19;
    document.font("Inter").text(label, 55, y, { width: 120 });
    document.font("Inter Semibold").fillColor("#17191c").text(value, 180, y, { width: 360 });
    document.fillColor("#4e5560");
  });

  const tableTop = 378;
  line(document, tableTop);
  const quantityLabel = invoice.unit === "hour" ? "STUNDEN" : "TAGE";
  document.font("Inter Semibold").fontSize(8).fillColor("#4e5560");
  document.text("LEISTUNG", 55, tableTop + 10, { width: 265 });
  document.text(quantityLabel, 330, tableTop + 10, { width: 65, align: "right" });
  document.text("SATZ", 405, tableTop + 10, { width: 60, align: "right" });
  document.text("BETRAG", 475, tableTop + 10, { width: 65, align: "right" });
  line(document, tableTop + 30);
  document.font("Inter").fontSize(9).fillColor("#17191c");
  document.text(invoice.description, 55, tableTop + 43, { width: 265, lineGap: 2 });
  document.text(decimal.format(invoice.quantity), 330, tableTop + 43, { width: 65, align: "right" });
  document.text(currency.format(invoice.unitRate), 405, tableTop + 43, { width: 60, align: "right" });
  document.text(currency.format(invoice.net), 475, tableTop + 43, { width: 65, align: "right" });
  line(document, tableTop + 90);

  const totalsTop = tableTop + 104;
  const totals = [
    ["Nettobetrag", currency.format(invoice.net)],
    [`Umsatzsteuer ${decimal.format(invoice.vatRate)} %`, currency.format(invoice.vat)],
  ] as const;
  totals.forEach(([label, value], index) => {
    const y = totalsTop + index * 21;
    document.font("Inter").fontSize(9).fillColor("#4e5560").text(label, 330, y, { width: 130 });
    document.font("Inter Semibold").fillColor("#17191c").text(value, 475, y, {
      width: 65,
      align: "right",
    });
  });
  line(document, totalsTop + 47);
  document.font("Inter Semibold").fontSize(11).text("Gesamtbetrag", 330, totalsTop + 59, { width: 130 });
  document.text(currency.format(invoice.gross), 475, totalsTop + 59, { width: 65, align: "right" });

  document.font("Inter").fontSize(9).fillColor("#17191c").text(
    `Bitte überweisen Sie ${currency.format(invoice.gross)} bis zum ${formatDate(invoice.dueDate)} unter Angabe der Rechnungsnummer ${invoice.number}.`,
    55,
    602,
    { width: 485, lineGap: 3 },
  );

  line(document, 741);
  document.font("Inter").fontSize(7).fillColor("#636b76");
  document.text([config.seller.name, ...addressLines(config.seller.address)].join("\n"), 55, 754, {
    width: 150,
    lineGap: 2,
  });
  const taxLabel = config.seller.taxRegistration.scheme === "VA" ? "USt-IdNr." : "Steuernummer";
  document.text(`${taxLabel}\n${config.seller.taxRegistration.value}\n${config.seller.email}`, 220, 754, {
    width: 145,
    lineGap: 2,
  });
  document.text(
    [
      "Bankverbindung",
      formatIban(config.seller.iban),
      ...(config.seller.bic === undefined ? [] : [`BIC ${config.seller.bic}`]),
    ].join("\n"),
    380,
    754,
    { width: 160, lineGap: 2 },
  );

  document.end();
  return output;
};

const facturInput = (config: InvoiceConfig, invoice: InvoiceModel): FacturXInvoiceInput => ({
  document: {
    id: invoice.number,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    typeCode: DocumentTypeCode.COMMERCIAL_INVOICE,
    ...(config.buyer.reference === undefined ? {} : { buyerReference: config.buyer.reference }),
  },
  seller: {
    name: config.seller.name,
    id: config.seller.taxRegistration.value,
    address: config.seller.address,
    contact: {
      ...(config.seller.contact === undefined ? {} : { name: config.seller.contact }),
      ...(config.seller.phone === undefined ? {} : { phone: config.seller.phone }),
      email: config.seller.email,
    },
    electronicAddress: { value: config.seller.email, schemeID: "EM" },
    taxRegistrations: [
      { id: config.seller.taxRegistration.value, schemeId: config.seller.taxRegistration.scheme },
    ],
  },
  buyer: {
    name: config.buyer.name,
    address: config.buyer.address,
    ...(config.buyer.contact === undefined ? {} : { contact: { name: config.buyer.contact } }),
    electronicAddress: { value: config.buyer.email, schemeID: "EM" },
  },
  lines: [
    {
      id: "1",
      name: invoice.description,
      quantity: invoice.quantity,
      unitCode: invoice.unit === "hour" ? UnitCode.HOUR : UnitCode.DAY,
      unitPrice: invoice.unitRate,
      lineTotal: invoice.net,
      vatCategoryCode: VatCategoryCode.STANDARD_RATE,
      vatRatePercent: invoice.vatRate,
    },
  ],
  payment: {
    meansCode: "58",
    dueDate: invoice.dueDate,
    paymentReference: invoice.number,
    iban: config.seller.iban,
    accountName: config.seller.name,
    ...(config.seller.bic === undefined ? {} : { bic: config.seller.bic }),
    termsDescription: `Zahlbar bis ${formatDate(invoice.dueDate)} ohne Abzug.`,
  },
  totals: {
    lineTotal: invoice.net,
    taxBasisTotal: invoice.net,
    taxTotal: invoice.vat,
    grandTotal: invoice.gross,
    duePayableAmount: invoice.gross,
    currency: "EUR",
  },
  vatBreakdown: [
    {
      categoryCode: VatCategoryCode.STANDARD_RATE,
      ratePercent: invoice.vatRate,
      taxableAmount: invoice.net,
      taxAmount: invoice.vat,
    },
  ],
  billingPeriod: { startDate: invoice.serviceStart, endDate: invoice.serviceEnd },
  ...(invoice.project === undefined
    ? {}
    : { references: [{ id: invoice.project, type: "project", name: invoice.project }] }),
});

export const createInvoicePdf = async (
  config: InvoiceConfig,
  invoice: InvoiceModel,
): Promise<Uint8Array> => {
  const basePdf = await renderBasePdf(config, invoice);
  const result = await embedFacturX({
    pdf: basePdf,
    input: facturInput(config, invoice),
    profile: Profile.EN16931,
    flavor: Flavor.ZUGFERD,
    validateBeforeEmbed: true,
    validateXsd: true,
    addPdfA3Metadata: true,
    rgbIccProfile: srgb2014,
    outputIntentIdentifier: "sRGB2014",
    unembeddedFonts: "throw",
    meta: {
      author: config.seller.name,
      title: `Rechnung ${invoice.number}`,
      subject: invoice.description,
      creator: "hours",
    },
  });
  const validation = validate(result.pdf, { profile: "facturx-en16931" });
  if (!validation.valid) {
    const finding = validation.errors[0];
    const detail = finding === undefined ? "unknown EN 16931 validation error" : `${finding.rule}: ${finding.message}`;
    throw new Error(`generated invoice is not EN 16931 compliant: ${detail}`);
  }
  return result.pdf;
};
