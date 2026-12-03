import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export type InvoiceAddress = {
  readonly line1: string;
  readonly line2?: string;
  readonly line3?: string;
  readonly postalCode: string;
  readonly city: string;
  readonly country: string;
};

export type InvoiceParty = {
  readonly name: string;
  readonly address: InvoiceAddress;
  readonly email: string;
  readonly contact?: string;
};

export type InvoiceConfig = {
  readonly version: 1;
  readonly reviewed: true;
  readonly seller: InvoiceParty & {
    readonly phone?: string;
    readonly taxRegistration: {
      readonly value: string;
      readonly scheme: "FC" | "VA";
    };
    readonly iban: string;
    readonly bic?: string;
  };
  readonly buyer: InvoiceParty & {
    readonly reference?: string;
  };
  readonly vatRate: number;
  readonly hoursPerDay: number;
  readonly dueDays: number;
  readonly outputDirectory?: string;
};

type JsonObject = Readonly<Record<string, unknown>>;

const objectAt = (value: unknown, location: string): JsonObject => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`${location} must be an object`);
  return value as JsonObject;
};

const keysAt = (value: JsonObject, allowed: readonly string[], location: string): void => {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) throw new Error(`${location} has unknown field "${unknown[0]}"`);
};

const stringAt = (value: JsonObject, key: string, location: string): string => {
  const item = value[key];
  if (typeof item !== "string" || item.trim() === "")
    throw new Error(`${location}.${key} must be a non-empty string`);
  return item.trim();
};

const optionalStringAt = (
  value: JsonObject,
  key: string,
  location: string,
): string | undefined => {
  const item = value[key];
  if (item === undefined) return undefined;
  if (typeof item !== "string" || item.trim() === "")
    throw new Error(`${location}.${key} must be a non-empty string when present`);
  return item.trim();
};

const addressAt = (value: unknown, location: string): InvoiceAddress => {
  const address = objectAt(value, location);
  keysAt(address, ["line1", "line2", "line3", "postalCode", "city", "country"], location);
  const country = stringAt(address, "country", location).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country))
    throw new Error(`${location}.country must use a two-letter ISO country code`);
  const line2 = optionalStringAt(address, "line2", location);
  const line3 = optionalStringAt(address, "line3", location);
  return {
    line1: stringAt(address, "line1", location),
    ...(line2 === undefined ? {} : { line2 }),
    ...(line3 === undefined ? {} : { line3 }),
    postalCode: stringAt(address, "postalCode", location),
    city: stringAt(address, "city", location),
    country,
  };
};

const partyAt = (value: unknown, location: string): InvoiceParty => {
  const party = objectAt(value, location);
  const email = stringAt(party, "email", location).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error(`${location}.email must be an email address`);
  const contact = optionalStringAt(party, "contact", location);
  return {
    name: stringAt(party, "name", location),
    address: addressAt(party.address, `${location}.address`),
    email,
    ...(contact === undefined ? {} : { contact }),
  };
};

export const defaultInvoiceConfigPath = (): string =>
  path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "hours", "invoice.json");

export const parseInvoiceConfig = (value: unknown): InvoiceConfig => {
  const config = objectAt(value, "invoice config");
  keysAt(
    config,
    ["version", "reviewed", "seller", "buyer", "vatRate", "hoursPerDay", "dueDays", "outputDirectory"],
    "invoice config",
  );
  if (config.version !== 1) throw new Error("invoice config.version must be 1");
  if (config.reviewed !== true)
    throw new Error("invoice config.reviewed must be true after checking every legal and payment field");

  const sellerSource = objectAt(config.seller, "invoice config.seller");
  keysAt(
    sellerSource,
    ["name", "address", "email", "contact", "phone", "taxRegistration", "iban", "bic"],
    "invoice config.seller",
  );
  const seller = partyAt(sellerSource, "invoice config.seller");
  const tax = objectAt(sellerSource.taxRegistration, "invoice config.seller.taxRegistration");
  keysAt(tax, ["value", "scheme"], "invoice config.seller.taxRegistration");
  if (tax.scheme !== "FC" && tax.scheme !== "VA")
    throw new Error('invoice config.seller.taxRegistration.scheme must be "FC" or "VA"');
  const iban = stringAt(sellerSource, "iban", "invoice config.seller")
    .replaceAll(" ", "")
    .toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(iban))
    throw new Error("invoice config.seller.iban must be an IBAN");

  const buyerSource = objectAt(config.buyer, "invoice config.buyer");
  keysAt(buyerSource, ["name", "address", "email", "contact", "reference"], "invoice config.buyer");
  const buyer = partyAt(buyerSource, "invoice config.buyer");

  if (typeof config.vatRate !== "number" || !Number.isFinite(config.vatRate) || config.vatRate <= 0 || config.vatRate > 100)
    throw new Error("invoice config.vatRate must be a number greater than 0 and at most 100");
  if (
    typeof config.hoursPerDay !== "number" ||
    !Number.isFinite(config.hoursPerDay) ||
    config.hoursPerDay <= 0
  )
    throw new Error("invoice config.hoursPerDay must be a number greater than 0");
  if (!Number.isInteger(config.dueDays) || (config.dueDays as number) < 0 || (config.dueDays as number) > 365)
    throw new Error("invoice config.dueDays must be an integer from 0 to 365");

  const phone = optionalStringAt(sellerSource, "phone", "invoice config.seller");
  const bic = optionalStringAt(sellerSource, "bic", "invoice config.seller")?.replaceAll(" ", "").toUpperCase();
  const reference = optionalStringAt(buyerSource, "reference", "invoice config.buyer");
  const outputDirectory = optionalStringAt(config, "outputDirectory", "invoice config");

  return {
    version: 1,
    reviewed: true,
    seller: {
      ...seller,
      ...(phone === undefined ? {} : { phone }),
      taxRegistration: {
        value: stringAt(tax, "value", "invoice config.seller.taxRegistration"),
        scheme: tax.scheme,
      },
      iban,
      ...(bic === undefined ? {} : { bic }),
    },
    buyer: {
      ...buyer,
      ...(reference === undefined ? {} : { reference }),
    },
    vatRate: config.vatRate,
    hoursPerDay: config.hoursPerDay as number,
    dueDays: config.dueDays as number,
    ...(outputDirectory === undefined ? {} : { outputDirectory }),
  };
};

export const readInvoiceConfig = async (configPath = defaultInvoiceConfigPath()): Promise<InvoiceConfig> => {
  let contents: string;
  try {
    contents = await readFile(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(`invoice config is missing: ${configPath}`);
    throw error;
  }
  try {
    return parseInvoiceConfig(JSON.parse(contents) as unknown);
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`invoice config is not valid JSON: ${configPath}`);
    throw error;
  }
};
