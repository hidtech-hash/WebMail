import sanitizeHtml from "sanitize-html";

/**
 * Email HTML is untrusted. This is the only path from received HTML to the browser:
 *  - allow-list of tags/attributes/styles (no script, style, form, iframe, object, svg, ...)
 *  - links only http(s)/mailto/tel, always opened in a new tab with noopener
 *  - remote images are removed unless the reader opts in (stops tracking pixels)
 *  - cid: images are inlined as data: URIs by the caller
 * The result is additionally shown inside a sandboxed iframe with its own CSP.
 */
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.%]+\s*(,\s*[\d.%]+\s*){2,3}\)|[a-z]{3,20})$/i;
const LEN = /^-?\d+(\.\d+)?(px|em|rem|%|pt|ex)?$/i;
const BOX = /^(-?\d+(\.\d+)?(px|em|rem|%|pt)?\s*){1,4}$/i;

const allowedStyles = {
  "*": {
    color: [COLOR],
    "background-color": [COLOR],
    "font-size": [LEN],
    "font-family": [/^[\w\s,"'-]+$/],
    "font-weight": [/^(normal|bold|bolder|lighter|[1-9]00)$/i],
    "font-style": [/^(normal|italic|oblique)$/i],
    "text-align": [/^(left|right|center|justify)$/i],
    "text-decoration": [/^(none|underline|line-through)$/i],
    "line-height": [/^[\d.]+(px|em|rem|%|pt)?$/i],
    "vertical-align": [/^(top|middle|bottom|baseline)$/i],
    width: [LEN],
    height: [LEN],
    "max-width": [LEN],
    padding: [BOX],
    margin: [BOX],
    border: [/^[\w\s#.,%-]+$/],
  },
};

const TAGS = [
  "a", "abbr", "b", "big", "blockquote", "br", "caption", "center", "code", "col", "colgroup", "dd", "del", "div",
  "dl", "dt", "em", "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "li", "ol", "p", "pre",
  "s", "small", "span", "strike", "strong", "sub", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr",
  "u", "ul",
];

export const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export interface SanitizeOptions {
  allowRemoteImages: boolean;
  /** content-id (without angle brackets) -> data: URI */
  cid: Map<string, string>;
}

const pick = (a: Record<string, string>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => a[k] !== undefined).map((k) => [k, a[k] as string]));

export function sanitizeEmailHtml(html: string, opts: SanitizeOptions): { html: string; remoteBlocked: number } {
  let remoteBlocked = 0;
  const clean = sanitizeHtml(html, {
    allowedTags: TAGS,
    allowedAttributes: {
      "*": ["style", "align", "dir", "lang"],
      a: ["href", "name", "title", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      table: ["width", "border", "cellpadding", "cellspacing", "bgcolor"],
      td: ["colspan", "rowspan", "width", "height", "valign", "bgcolor"],
      th: ["colspan", "rowspan", "width", "height", "valign", "bgcolor"],
      font: ["color", "size", "face"],
    },
    allowedStyles,
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["data", "http", "https"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer nofollow" }),
      img: (_tag, attribs) => {
        const src = (attribs.src ?? "").trim();
        const base = pick(attribs, ["alt", "title", "width", "height"]);
        if (/^cid:/i.test(src)) {
          const data = opts.cid.get(src.slice(4).replace(/^<|>$/g, ""));
          return { tagName: "img", attribs: data ? { ...base, src: data } : base };
        }
        if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) return { tagName: "img", attribs: { ...base, src } };
        if (/^https?:\/\//i.test(src)) {
          if (opts.allowRemoteImages) return { tagName: "img", attribs: { ...base, src } };
          remoteBlocked += 1;
        }
        return { tagName: "img", attribs: base };
      },
    },
  });
  return { html: clean, remoteBlocked };
}

/** Plain text from HTML we composed ourselves (the plain-text alternative of an outgoing mail). */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|li|tr|blockquote)\s*>/gi, "\n");
  return sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Outgoing HTML from the composer: same allow-list, but images are only inline data: URIs we produced. */
export function sanitizeOutgoingHtml(html: string): string {
  return sanitizeEmailHtml(html, { allowRemoteImages: false, cid: new Map() }).html;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const BASE_STYLE =
  "body{font:14px/1.55 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;margin:16px;color:#0f172a;" +
  "word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}" +
  "blockquote{border-left:3px solid #cbd5e1;margin:8px 0;padding-left:12px;color:#475569}" +
  "table{max-width:100%}pre{white-space:pre-wrap}a{color:#206748}" +
  ".hdr{border-bottom:1px solid #e2e8f0;margin:0 0 16px;padding-bottom:12px;font-size:13px}.hdr h1{font-size:18px;margin:0 0 8px}" +
  "@media print{body{margin:0}}";

export function wrapDocument(body: string, extra?: { header?: string; nonce?: string }): string {
  const script = extra?.nonce ? `<script nonce="${extra.nonce}">window.addEventListener("load",function(){window.print()})</script>` : "";
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">` +
    `<base target="_blank"><style>${BASE_STYLE}</style></head><body>${extra?.header ?? ""}${body}${script}</body></html>`
  );
}
