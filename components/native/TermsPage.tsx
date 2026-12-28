import { SiteChrome } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import { SectionBody } from "./SectionBody";
import { CtaRow } from "./CtaRow";

// /terms/ — the terms are read linearly, like a contract, so the page is one
// centered reading column with numbered section headings and no side rail.
export default function TermsPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = content.sections ?? [];
  return (
    <SiteChrome config={config}>
      <div className="sv-page sv-doc sv-doc-narrow">
        <header className="sv-doc-head">
          <h1 className="sv-doc-title">{content.h1}</h1>
          {content.heroText ? <p className="sv-doc-lead">{content.heroText}</p> : null}
        </header>
        <div className="sv-doc-body">
          {sections.map((section, i) => (
            <section key={section.id} id={section.id} className="sv-doc-section">
              <h2>
                <span className="sv-doc-num" aria-hidden="true">
                  {i + 1}.
                </span>{" "}
                {section.title}
              </h2>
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
