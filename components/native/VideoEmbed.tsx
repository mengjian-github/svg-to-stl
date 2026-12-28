import { youtubeEmbedSrc } from "@/lib/content";

// Authored JSX cannot emit a raw iframe; allowlisted YouTube URLs become
// youtube-nocookie embeds here.
export function VideoEmbed({ src, title }: { src: string; title: string }) {
  const embed = youtubeEmbedSrc(src);
  if (!embed) return null;
  return (
    <div style={{ aspectRatio: "16 / 9", maxWidth: 760 }}>
      <iframe
        src={embed}
        title={title}
        allowFullScreen
        style={{ width: "100%", height: "100%", border: 0, borderRadius: 10 }}
      />
    </div>
  );
}
