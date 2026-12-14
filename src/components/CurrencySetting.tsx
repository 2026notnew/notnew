import { cookies, headers } from "next/headers";
import { CURRENCY_COOKIE, getRates } from "@/lib/fx";
import { normalizeCurrency, viewerFor } from "@/lib/money";
import { CurrencyPicker } from "@/components/CurrencyPicker";
import { getAccount } from "@/lib/prefs";

const FIRST = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF"];

export async function CurrencySetting() {
  const [jar, h, rates, account] = await Promise.all([cookies(), headers(), getRates(), getAccount()]);
  const auto = viewerFor(null, h.get("accept-language"), rates).currency;
  const picked = normalizeCurrency(account?.pref?.currency ?? jar.get(CURRENCY_COOKIE)?.value, rates);
  const rest = Object.keys(rates).filter((c) => !FIRST.includes(c)).sort();
  const currencies = [...FIRST.filter((c) => rates[c]), ...rest];
  return <CurrencyPicker current={auto} picked={picked} currencies={currencies} />;
}
