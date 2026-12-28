import { SiteChrome } from "@/components/site/SiteChrome";
import { Faq } from "@/components/Layout";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import Converter from "./Converter";
import { SectionBody } from "./SectionBody";

// / — the tool is the first screen: one compact headline line, then the
// converter. The short answer and the long copy follow in approved order.
export default function HomePage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  return (
    <SiteChrome config={config}>
      <div className="sv-page">
        <h1 className="sv-hero-title">{content.h1}</h1>
        <Converter t={t} language={config.language} />
        <p className="sv-short-answer">{content.heroText}</p>

        {(content.sections ?? []).map((section) => (
          <section key={section.id} id={section.id} className="sv-section">
            <h2>{section.title}</h2>
            <SectionBody section={section} />
          </section>
        ))}

        {content.faq?.length ? (
          <section id="faq" className="sv-section sv-faq-section">
            <h2>FAQ</h2>
            <Faq items={content.faq.map((item) => ({ question: item.question, answer: item.answer }))} />
          </section>
        ) : null}
      </div>
    </SiteChrome>
  );
}
