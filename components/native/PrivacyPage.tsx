import { Faq } from "@/components/Layout";
import { SiteChrome } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import { SectionBody } from "./SectionBody";
import { CtaRow } from "./CtaRow";

// /privacy/ — the visitor wants to know what happens to the files they drop
// on the converter, so the privacy answer is scannable: a short lead, a
// section index on the left, and the policy body beside it.
export default function PrivacyPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = content.sections ?? [];
  return (
    <SiteChrome config={config}>
      <div className="sv-page sv-doc">
        <header className="sv-doc-head">
          <h1 className="sv-doc-title">{content.h1}</h1>
          {content.heroText ? <p className="sv-doc-lead">{renderCopy(content.heroText)}</p> : null}
        </header>
        <div className="sv-doc-grid">
          <nav className="sv-doc-toc" aria-label={content.h1}>
            <ol>
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`}>{s.title}</a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="sv-doc-body">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="sv-doc-section">
                <h2>{section.title}</h2>
                <SectionBody section={section} />
              </section>
            ))}
            {content.faq?.length ? (
              <section id="faq" className="sv-doc-section">
                <h2>FAQ</h2>
                <Faq items={content.faq.map(({ question, answer }) => ({ question, answer }))} />
              </section>
            ) : null}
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
