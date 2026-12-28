import type { PageSection } from "@/lib/content";
import { VideoEmbed } from "@/components/VideoEmbed";

// One section's body: paragraph, list, steps, table, image, video — rendered
// in the order the content file gives them, never re-ordered by id.
export function SectionBody({ section }: { section: PageSection }) {
  return (
    <>
      {section.body ? <p>{renderInline(section.body)}</p> : null}
      {section.steps?.length ? (
        <ol className="sv-steps">
          {section.steps.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{renderCopy(step.body)}</p>
            </li>
          ))}
        </ol>
      ) : null}
      {section.items?.length ? (
        <ul className="sv-points">
          {section.items.map((item) => (
            <li key={item.title}>
              <strong>{item.title}</strong>: {renderInline(item.body)}
            </li>
          ))}
        </ul>
      ) : null}
      {section.table ? (
        <div className="ss-scroll">
          <table className="sv-table">
            {section.table.caption ? <caption>{section.table.caption}</caption> : null}
            <thead>
              <tr>
                {section.table.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {section.table.rows.map((row, i) => (
                <tr key={i}>
                  {row.cells.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {section.image ? (
        <figure>
          <img src={section.image.src} alt={section.image.alt} loading="lazy" />
          {section.image.caption ? <figcaption>{section.image.caption}</figcaption> : null}
        </figure>
      ) : null}
      {section.video ? <VideoEmbed src={section.video.src} title={section.video.title} /> : null}
    </>
  );
}

function renderInline(text: string) {
  const parts: React.ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const href = m[2] === "/" ? "#converter" : m[2];
    parts.push(
      <a key={k++} href={href}>
        {m[1]}
      </a>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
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
