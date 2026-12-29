import { SiteChrome } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import { SectionBody } from "./SectionBody";
import { ContactForm } from "@/components/site/ContactForm";

// /contact/ — the visitor's job is to send a message, so the form is the
// first thing on the page, with what to include beside it and the policy
// sections below.
export default function ContactPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = content.sections ?? [];
  return (
    <SiteChrome config={config}>
      <div className="sv-page sv-contact">
        <div className="sv-contact-grid">
          <header className="sv-contact-head">
            <h1 className="sv-doc-title">{content.h1}</h1>
            {content.heroText ? <p className="sv-doc-lead">{renderCopy(content.heroText)}</p> : null}
          </header>
          <div className="sv-contact-card">
            <ContactForm strings={t} />
          </div>
        </div>
        {sections.length ? (
          <div className="sv-contact-sections">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="sv-doc-section">
                <h2>{section.title}</h2>
                <SectionBody section={section} />
              </section>
            ))}
          </div>
        ) : null}
      </div>
      <p className="sv-page sv-doc-back">
        <a href="/#converter" className="quiet-link">
          {t.convertCta}
        </a>
      </p>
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
