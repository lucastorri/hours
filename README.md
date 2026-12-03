# hours

Format transformers for canonical `.hours` files owned by the [Todo CLI](https://github.com/lucastorri/todo).

This repository deliberately has no hours parser or editor grammar. `todo hours` owns validation, vault resolution, creation, appending, raw reads, and the versioned JSON contract. This CLI reports on and converts that JSON.

## Requirements

- Node.js 22.6 or newer
- `todo` on `PATH`

Install once from this checkout:

```sh
npm install
npm link
```

`npm link` puts `bin/hours` on `PATH`. The launcher runs the TypeScript directly, adding
`--experimental-strip-types` on Node versions before 23.6; there is no build step.
Changes in the checkout take effect immediately.

## Usage

Transform a file from the configured Todo vault:

```sh
hours export report --vault 'Work/Client'
hours export softwaretechnik --vault 'Work/Client' --interval 2026-11
```

Transform an arbitrary file outside the vault:

```sh
hours export simple --input ./project.hours
```

For an external file, `hours` reads the bytes and pipes them to `todo hours parse`. For a vault reference, it calls `todo hours show <reference> --json`. The host file path is never passed to Todo.

Supported format names:

- `report` (`stats` alias): totals grouped by month, ISO week, and day
- `softwaretechnik` (`st-yaml` alias): one Softwaretechnik YAML record per day
- `simple`: canonical entry lines only

`--interval YYYY-MM` limits any format to one month. `--input` defaults to `project.hours` when `--vault` is absent.

Set `TODO_BIN` to an alternate Todo executable when testing or when it is not on `PATH`.

## Monthly capacity

Record the first contractual day in the project's `.hours` file:

```text
@start=2026-11-09
```

Then compare one month's recorded hours with its weekday allowance:

```sh
hours capacity --vault 'Work/Client' --interval 2026-11
```

The allowance is Monday–Friday from the later of the month's first day and
`@start`, inclusive, multiplied by `hoursPerDay` from the invoice
configuration. Public holidays are not subtracted. Without `@start`, the
project is treated as active for the whole month. Without `--interval`, the
current month is used.

The command prints only the balance: `You can add 8 extra hours.` in green, or
`You have 2 extra hours.` in red. Colour is emitted only when stdout is a
terminal.

## Invoices

Put the project's contractual rate in the `.hours` file:

```text
@rate=135/hour
```

For a daily rate, use `day` to take the configured hours per day:

```text
@rate=850/day
```

Then create one monthly invoice:

```sh
hours invoice \
  --vault 'Work/Client' \
  --interval 2026-11
```

The result is a German-language PDF/A-3 invoice with embedded ZUGFeRD/Factur-X
EN 16931 XML. Both the XML schema and EN 16931 business rules are validated
before the file is written. `--interval` is required. The invoice number
defaults to the first day after the service month, the issue date defaults to
today, and the description defaults to
`Softwareentwicklung im <German month> <year>`. `--number`, `--date`, and
`--description` override those defaults. An existing output file is never
overwritten.

Without `--output`, the invoice is written under the configured
`outputDirectory`. Pass a directory to `--output` to override that location,
or a `.pdf` path to choose the exact file. Missing output directories are
created. Generated names use
`<invoice-number>-<client>-<project>-<interval>.pdf`, taking client and
project from `@client` and `@project`; the configured buyer name is the client
fallback and an absent project is omitted. The final output line is the
absolute path of the created PDF.

`@rate` uses `<amount>/hour` for hourly work or `<daily-amount>/day` for a
daily contract. `hoursPerDay` in the invoice configuration supplies the
conversion from tracked hours to invoice days. A project may override it
explicitly, for example `@rate=850/7.5`. The invoice retains days and the daily
rate as its quantity and unit price. `--rate` overrides `@rate` for an
exceptional invoice; an amount without a basis is accepted there as an hourly
rate for compatibility.

`@start` also limits the first invoice's service period. For example,
`@start=2026-11-09` renders 9–30 November for the November invoice; later
monthly invoices begin on the first day of their month.

Invoice identity, recipient, tax, and payment data live outside the repository
at `${XDG_CONFIG_HOME:-~/.config}/hours/invoice.json`. Use `--config <path>` to
select another file. Start with `reviewed: false`; change it to `true` only after
replacing and checking every value:

```json
{
  "version": 1,
  "reviewed": false,
  "seller": {
    "name": "Your current legal name",
    "address": {
      "line1": "Current street and number",
      "postalCode": "Current postal code",
      "city": "Current city",
      "country": "DE"
    },
    "email": "current@example.com",
    "phone": "+49 ...",
    "taxRegistration": {
      "value": "Current tax number or VAT ID",
      "scheme": "FC"
    },
    "iban": "Current IBAN",
    "bic": "Current BIC"
  },
  "buyer": {
    "name": "Client's legal name",
    "contact": "Accounts-payable contact",
    "address": {
      "line1": "Client street and number",
      "postalCode": "Client postal code",
      "city": "Client city",
      "country": "DE"
    },
    "email": "invoices@client.example"
  },
  "vatRate": 19,
  "hoursPerDay": 8,
  "dueDays": 10,
  "outputDirectory": "~/Documents/invoices"
}
```

`taxRegistration.scheme` is `FC` for a German tax number and `VA` for a VAT ID.
The optional `buyer.reference` holds a purchase-order, customer, or routing
reference when the client requires one.

The derived invoice number follows this project's one-invoice-per-month
convention without storing an accounting sequence. Use `--number` when that
convention does not apply; uniqueness remains the seller's responsibility.
The configuration gate prevents the old generator's stale personal data from
being copied silently. Format validation cannot verify that business facts
such as addresses, tax treatment, service description, or invoice number are
true.

## Development

```sh
npm test
npm run typecheck
```
