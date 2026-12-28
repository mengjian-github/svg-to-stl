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
        <p className="sv-short-answer">{renderCopy(content.heroText)}</p>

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
