// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  skip: "Skip to content",
  menu: "Menu",
  navLabel: "Site",
  convertCta: "Convert",
  // The converter's controls.
  chooseFile: "Choose SVG file",
  dropHint: "Drop your SVG here, or",
  tryGear: "Try the gear sample",
  widthMm: "Width (mm)",
  extrusionMm: "Extrusion height (mm)",
  curveDetail: "Curve detail",
  curveCoarse: "64 — Coarse",
  curveStandard: "128 — Standard",
  curveFine: "256 — Fine",
  moreOptions: "More options",
  reset: "Reset",
  // Primary button states (one shape and hue; the words say the next step).
  startNotReady: "Add an SVG file to convert",
  startReady: "Convert to STL",
  startWorking: "Converting…",
  // Result readout.
  resultHeading: "Verified binary STL",
  dimensions: "Dimensions",
  volume: "Volume",
  triangles: "Triangles",
  holeOpen: "Hole open",
  edgesClosed: "Edges closed",
  downloadStl: "Download STL",
  silhouette: "Silhouette",
  modelView: "Extruded model",
  viewHint: "Drag to rotate · scroll to zoom",
  feedbackInvite: "Did the model come out right?",
  feedbackLink: "Tell us how the conversion went",
  // Sample.
  sampleLabel: "Sample gear",
  // Errors, each naming the fix.
  errorScript: "This SVG contains a script or event handler, which the converter never runs. Remove the script and export plain geometry, then try again.",
  errorExternal: "This SVG references an external file or image. Nothing may be fetched from the network — embed or flatten the shapes in your editor, then try again.",
  errorMalformed: "This file is not valid SVG markup. Re-export it from your drawing program and try again.",
  errorNoOutline: "No closed outline was found. The converter extrudes closed paths and basic shapes — close the path around your shape in your editor, then try again.",
  errorOpenStroke:
    "This SVG draws shapes with a stroke and no fill, so there is no enclosed area to extrude yet. Outline the strokes into filled paths in your editor (Illustrator: Object ▸ Path ▸ Outline Stroke; Inkscape: Path ▸ Stroke to Path; Figma: Outline stroke), export the SVG again, and retry.",
  errorTooComplex: "This drawing has too many points to convert in the browser. Simplify the geometry or lower the curve detail, then try again.",
  errorUnknown: "The conversion failed. Check the file and try again.",
  fileTooLarge: "This file is over 8 MB. Trim it or pick a smaller one.",
  // Contact form.
  contactName: "Name (optional)",
  contactEmail: "Email for the reply",
  contactMessage: "Message",
  contactSend: "Send message",
  contactSending: "Sending…",
  contactSent: "Your message was sent. Thank you — most messages get a reply within a few days.",
  contactEmpty: "Write your message first.",
  contactEmailNeeded: "Add the email you want the reply at.",
  contactFailed: "The message could not be sent. Check your connection and try again — your text is kept.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
