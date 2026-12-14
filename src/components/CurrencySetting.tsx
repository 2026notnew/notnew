import { cookies, headers } from "next/headers";
import { CURRENCY_COOKIE, getRates } from "@/lib/fx";
import { normalizeCurrency, viewerFor } from "@/lib/money";
import { CurrencyPicker } from "@/components/CurrencyPicker";

const FIRST = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF"];

export async function CurrencySetting() {
  const [jar, h, rates] = await Promise.all([cookies(), headers(), getRates()]);
  const auto = viewerFor(null, h.get("accept-language"), rates).currency;
  const picked = normalizeCurrency(jar.get(CURRENCY_COOKIE)?.value, rates);
  const rest = Object.keys(rates).filter((c) => !FIRST.includes(c)).sort();
  const currencies = [...FIRST.filter((c) => rates[c]), ...rest];
  return <CurrencyPicker current={auto} picked={picked} currencies={currencies} />;
}
