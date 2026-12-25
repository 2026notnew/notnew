import Link from "next/link";
import { FindCard } from "@/components/FindCard";
import { FavoriteStar } from "@/components/FavoriteStar";
import { MuteButton } from "@/components/MuteButton";
import { getAccount, muteFilter } from "@/lib/prefs";
import { viewerIsStaff } from "@/lib/auth";
import { getFindsInCategory, modelChips, styleChips } from "@/lib/queries";
import { STYLE_CONFIG, inStyleScope } from "@/lib/styles";
import { chipHref, knownChips, parseChips, toggleChip } from "@/lib/chips";
import { ancestorsOf, categoryPath, descendantKeys, type CategoryRow } from "@/lib/categories";
import { favoriteState, getCategories } from "@/lib/categories-db";

/** One category page: the node, its children as filters, and everything under it. */
export async function CategoryView({ node, model: wanted, style: wantedStyle }: { node: CategoryRow; model?: string | null; style?: string | null }) {
  const [all, fav, staff, account, hide] = await Promise.all([getCategories(), favoriteState(), viewerIsStaff(), getAccount(), muteFilter(node.key)]);
  const muted = !!account?.muted.includes(node.key);
  const parent = node.parentKey ? all.find((c) => c.key === node.parentKey) : undefined;
  const trail = ancestorsOf(all, node.key);
  // Filters are the node's own children; on a page with none, its siblings.
  const hasKids = all.some((c) => c.parentKey === node.key);
  const base = hasKids ? node : (parent ?? node);
  const kids = all.filter((c) => c.parentKey === base.key);
  const keys = descendantKeys(all, node.key);
  const slugs = all.filter((c) => keys.includes(c.key)).map((c) => c.slug);
  // Models (Rolex: Submariner, GMT-Master) filter a maker's page; an unknown one is ignored.
  // Several can be on at once (?model=submariner,gmt-master): either model, and every other filter too.
  const wantedModels = parseChips(wanted);
  const wantedStyles = parseChips(wantedStyle);
  const styled = inStyleScope(node.key, (k) => all.find((c) => c.key === k)?.parentKey ?? null);
  const knownStyles = new Set(STYLE_CONFIG.styles.map((s) => s.slug));
  const style = wantedStyles.filter((s) => knownStyles.has(s));
  const models = await modelChips(node.key, staff, 2, style);
  const model = knownChips(wantedModels, models.map((m) => m.slug));
  // Styles (Mid-Century, Art Deco, French Provincial) cut across the design families (config/styles.json).
  const styles = styled ? await styleChips(keys, staff, 2, model) : [];
  const finds = await getFindsInCategory(keys, slugs, 48, staff, model, style, hide);
  const here = categoryPath(all, node.key);
  // "Aviation Posters" under Posters, "1980s Rock & Pop" for a decade under a genre; elsewhere the label.
  const label = /^\d{4}s$/.test(node.label) && parent
    ? `${node.label} ${parent.label}`
    : trail.some((c) => c.key === "POSTERS") ? `${node.label} Posters` : node.label;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8">
        {trail.length > 0 && (
          <nav aria-label="Breadcrumb" className="text-sm text-zinc-500">
            {trail.map((c, i) => (
              <span key={c.key}>
                {i > 0 && " › "}
                <Link href={categoryPath(all, c.key)} className="hover:underline">
                  {i === 0 && trail.length === 1 ? "← " : ""}
                  {c.label}
                </Link>
              </span>
            ))}
          </nav>
        )}
        <h1 className="flex items-center gap-2 text-3xl font-black tracking-tight">
          {label}
          <FavoriteStar categoryKey={node.key} label={label} isFavorite={fav.keys.includes(node.key)} signedIn={fav.signedIn} />
          <MuteButton categoryKey={node.key} label={label} muted={muted} signedIn={fav.signedIn} />
        </h1>
        {muted && (
          <p className="mt-1 text-xs text-zinc-500">
            Muted: hidden from Hot Finds and other category pages. Search still shows it.
          </p>
        )}
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{node.blurb || parent?.blurb}</p>
        {kids.length > 0 && (
          <nav className="mt-4 flex flex-wrap gap-2 text-sm">
            {[{ key: base.key, slug: "", label: `All ${base.label.toLowerCase()}` }, ...kids].map((c) => {
              const active = c.key === node.key;
              return (
                <Link
                  key={c.key}
                  href={categoryPath(all, c.slug ? c.key : base.key)}
                  className={`rounded-full border px-3 py-1 ${
                    active
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-black"
                      : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  }`}
                >
                  {c.label}
                </Link>
              );
            })}
          </nav>
        )}
        {styles.length > 0 && (
          <nav aria-label="Collections" className="mt-3 flex flex-wrap gap-2 text-xs">
            {[{ slug: "", label: "All collections", count: 0 }, ...styles].map((st) => {
              const active = st.slug ? style.includes(st.slug) : style.length === 0;
              return (
                <Link
                  key={st.slug || "all"}
                  href={chipHref(here, { model, style: st.slug ? toggleChip(style, st.slug) : [] })}
                  scroll={false}
                  className={`rounded-full border px-2.5 py-0.5 ${
                    active
                      ? "border-amber-700 bg-amber-700 text-white dark:border-amber-300 dark:bg-amber-300 dark:text-black"
                      : "border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950"
                  }`}
                >
                  {st.label}
                  {st.count > 0 && <span className="ml-1 opacity-60">{st.count}</span>}
                </Link>
              );
            })}
          </nav>
        )}
        {models.length > 0 && (
          <nav aria-label="Models" className="mt-3 flex flex-wrap gap-2 text-xs">
            {[{ slug: "", label: `All ${node.label}`, count: 0 }, ...models].map((m) => {
              const active = m.slug ? model.includes(m.slug) : model.length === 0;
              return (
                <Link
                  key={m.slug || "all"}
                  href={chipHref(here, { model: m.slug ? toggleChip(model, m.slug) : [], style })}
                  scroll={false}
                  className={`rounded-full border px-2.5 py-0.5 ${
                    active
                      ? "border-zinc-700 bg-zinc-700 text-white dark:border-zinc-300 dark:bg-zinc-300 dark:text-black"
                      : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  }`}
                >
                  {m.label}
                  {m.count > 0 && <span className="ml-1 opacity-60">{m.count}</span>}
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {finds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 py-20 text-center text-zinc-500 dark:border-zinc-700">
          No finds in {label} yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {finds.map((find) => (
            <FindCard key={find.id} find={find} saved={account?.saved.has(find.id)} />
          ))}
        </div>
      )}
    </main>
  );
}
