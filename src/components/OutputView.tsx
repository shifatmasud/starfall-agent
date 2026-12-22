import type { OutputPart } from "../output";

/**
 * Chat output: image / video / audio / file a tool or card returned.
 * Calm by construction — full-width media, native controls, never
 * autoplay, no referrer leak, lazy image loading for weak phones.
 * Tap an image/file to open it full size in a new tab.
 */
export function OutputView({ outputs }: { outputs: OutputPart[] }) {
  if (!outputs.length) return null;
  return (
    <div className="output-list">
      {outputs.map((o, i) => (
        <figure className="output-figure" key={`${o.kind}-${i}`}>
          {o.kind === "image" && (
            <a href={o.src} target="_blank" rel="noopener noreferrer" className="output-link">
              <img
                className="output-media"
                src={o.src}
                alt={o.alt ?? o.name ?? "Image from Starfall"}
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            </a>
          )}
          {o.kind === "video" && (
            <video
              className="output-media"
              src={o.src}
              controls
              playsInline
              preload="metadata"
              aria-label={o.alt ?? o.name ?? "Video from Starfall"}
            />
          )}
          {o.kind === "audio" && (
            <audio
              className="output-audio"
              src={o.src}
              controls
              preload="metadata"
              aria-label={o.alt ?? o.name ?? "Audio from Starfall"}
            />
          )}
          {o.kind === "file" && (
            <a
              className="output-file"
              href={o.src}
              target="_blank"
              rel="noopener noreferrer"
              download={o.name}
            >
              {o.name ?? "Open file"}
            </a>
          )}
          {(o.alt || (o.name && o.kind !== "file")) && (
            <figcaption className="output-caption">{o.alt ?? o.name}</figcaption>
          )}
        </figure>
      ))}
    </div>
  );
}
