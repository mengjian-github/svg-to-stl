import Link from "next/link";
import { resolveHref } from "@/lib/content";
import type { Route, SiteConfig } from "@/lib/site-config";
import type { PageCta } from "@/lib/content";

// The page's approved calls to action: the primary as a filled button,
// the rest as quiet underlined links.
export function CtaRow({ ctas, routes, config }: { ctas: PageCta[]; routes?: Route[]; config?: SiteConfig }) {
  if (!ctas.length) return null;
  return (
    <>
      {ctas.map((cta, i) => {
        const href = routes ? resolveHref(cta.href, routes) : cta.href;
        if (cta.primary || i === 0) {
          return (
            <Link key={cta.href + cta.label} className="sv-button" href={href}>
              {cta.label}
            </Link>
          );
        }
        return (
          <Link key={cta.href + cta.label} className="sv-button-secondary" href={href}>
            {cta.label}
          </Link>
        );
      })}
      {config ? null : null}
    </>
  );
}
