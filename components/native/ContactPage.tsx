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
            {content.heroText ? <p className="sv-doc-lead">{content.heroText}</p> : null}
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
        <p className="sv-doc-back">
          <a href="/#tool" className="quiet-link">
            {t.convertCta}
          </a>
        </p>
      </div>
    </SiteChrome>
  );
}
