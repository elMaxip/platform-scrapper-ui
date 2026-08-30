// Las monedas que se ofrecen, y cuáles se pueden convertir.
//
// Un módulo propio y no parte de `searchConfig.ts` por una razón concreta: la
// lista de convertibles la necesita también `platforms.ts` para validar un
// precio escrito como “500 USD”, y `searchConfig.ts` importa *valores* de
// `platforms.ts`. Los dos importándose valores mutuamente es un ciclo real —
// con tipos no pasaba nada porque desaparecen al compilar— y el síntoma es
// `PLATFORM_KEYS` indefinido mientras el módulo todavía se está evaluando.

/**
 * The currencies offered for a search city.
 *
 * A subset of `Currency` in utils.py, on purpose. That enum is what the monitor
 * *accepts* — it still holds a dozen codes withdrawn from circulation years ago
 * (CYP, EEK, LTL, LVL, MTL, ROL, SIT, SKK, TRL, HRK), kept there so a file
 * written when they were offered keeps loading. Offering them is a different
 * question: a picker of forty-two entries, ten of which are currencies that no
 * longer exist, is a picker nobody reads to the end of.
 *
 * The currency does exactly one thing, and knowing it is what makes the list
 * the right length: it converts a bound written as `500 USD` into what the city
 * being searched prices in. Leaving it unset is the safe answer and is the
 * default — the number is then sent exactly as written.
 *
 * Latin America first, because that is where this monitor looks. **None of
 * those has an exchange rate**: the converter is the ECB's table and the ECB
 * publishes no rate for CLP, ARS, COP, PEN or UYU. Naming one is still worth
 * doing — it says what the city prices in, and a bound written in the same
 * currency needs no conversion at all — and a bound in another currency is sent
 * as the plain number with a warning in the log rather than raising, which is
 * what it used to do. See `convert_price` in utils.py.
 */
export const CURRENCIES: string[] = [
  // The region.
  'CLP', 'ARS', 'BRL', 'COP', 'MXN', 'PEN', 'UYU',
  // The ones a bound is realistically written in.
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY', 'CNY', 'INR', 'KRW',
  'NZD', 'SGD', 'HKD', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF',
  'RON', 'BGN', 'TRY', 'RUB', 'ILS', 'IDR', 'MYR', 'PHP', 'THB',
]

/**
 * The codes the converter actually holds a rate for.
 *
 * Mirrors `convertible_currencies()` in utils.py, which reads them off
 * `CurrencyConverter` rather than keeping a copy. The copy is here for one
 * reason: to say so in the form, beside the field, instead of leaving somebody
 * to discover it from a log line after a search has already run with the wrong
 * bound.
 */
export const CONVERTIBLE_CURRENCIES = new Set([
  'AUD', 'BGN', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP',
  'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'ISK', 'JPY', 'KRW', 'MXN', 'MYR',
  'NOK', 'NZD', 'PHP', 'PLN', 'RON', 'RUB', 'SEK', 'SGD', 'THB', 'TRY',
  'USD', 'ZAR',
])
