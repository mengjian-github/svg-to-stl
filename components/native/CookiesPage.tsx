import { SiteChrome } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import { SectionBody } from "./SectionBody";
import { CtaRow } from "./CtaRow";

// /cookies/ — a short policy: the browser-storage answer sits in a single
// wide column of plain sections, each with its own anchor.
export default function CookiesPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = content.sections ?? [];
  return (
    <SiteChrome config={config}>
      <div className="sv-page sv-doc">
        <header className="sv-doc-head">
          <h1 className="sv-doc-title">{content.h1}</h1>
          {content.heroText ? <p className="sv-doc-lead">{content.heroText}</p> : null}
        </header>
        <div className="sv-doc-body">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="sv-doc-section">
              <h2>{section.title}</h2>
              <SectionBody section={section} />
            </section>
          ))}
          {content.ctas?.length ? (
            <div className="sv-cta-row">
              <CtaRow ctas={content.ctas} />
            </div>
          ) : null}
          <p className="sv-doc-back">
            <a href="/#tool" className="quiet-link">
              {t.convertCta}
            </a>
          </p>
        </div>
      </div>
    </SiteChrome>
  );
}
