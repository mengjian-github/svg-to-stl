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
          {content.heroText ? <p className="sv-doc-lead">{renderCopy(content.heroText)}</p> : null}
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
            <a href="/#converter" className="quiet-link">
              {t.convertCta}
            </a>
          </p>
        </div>
      </div>
    </SiteChrome>
  );
}


function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
