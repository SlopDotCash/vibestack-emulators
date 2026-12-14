import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Schema as S } from "effect";
import { escapeHtml as html } from "vibestack/emulate";
import { labStory } from "./lab-catalog.ts";

function requireThat(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(reason);
}

const text = S.NonEmptyString;
const sha = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const entry = S.Struct({
  key: S.String.check(S.isPattern(/^[a-z0-9-]+$/)), scene: text, title: text, heading: text, html: text,
  hash: sha, tags: S.Record(text, S.Int), large: S.optionalKey(sha), small: S.optionalKey(sha),
});
const reference = S.Struct({ source: text, style: text, views: S.Int, url: text, pages: S.NonEmptyArray(entry) });
const base = new URL("./", import.meta.url);
const capture = S.decodeUnknownSync(S.Struct({
  date: text, inputs: S.Record(text, sha), products: S.Struct({ "alpha-phone": reference, "the-network": reference }),
}))(JSON.parse(readFileSync(new URL("reference-pages.json", base), "utf8")));
const hash = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const bind = `data-story="${html(labStory)}" data-quint="labCommit"`;
const portrait = "(max-width:700px) and (orientation:portrait),(max-aspect-ratio:4/5)";

function localReference(id: string) {
  if (id === "alpha-phone" || id === "the-network") return capture.products[id];
  return undefined;
}

export function sourceDetails(id: string) {
  const source = localReference(id);
  if (!source) return;
  const root = id === "alpha-phone" ? "/" : "/network";
  return {
    date: capture.date, evidence: source.source, hash: capture.inputs[root], path: "/" + id + "/reference",
    pages: source.pages.map(row => ({ view: row.key, heading: row.heading, observedTags: row.tags, sha256: row.hash })),
  };
}

function backdrop(row: typeof entry.Type) {
  function image(size: "large" | "small") {
    const bytes = readFileSync(new URL("reference-scenes/" + row.key + "-" + size + ".jpg", base));
    requireThat(hash(bytes) === row[size], "Unexpected background asset");
    return "url(data:image/jpeg;base64," + bytes.toString("base64") + ")";
  }
  if (!row.large && !row.small) return "";
  return `#stage{background:${image("large")} center/cover no-repeat}
    #stage>:is(.sky,.night,.deep,.waves,.shadow,#scene,#spin,.hotspots){display:none!important}
    .turn{visibility:hidden!important}.closeout h2{margin-left:0}
    @media ${portrait}{#stage{background-image:${image("small")}}.story.active:not(.closeout){transform:none!important}}`;
}

export function referencePage(id: string, query: URLSearchParams) {
  const source = localReference(id);
  requireThat(source && source.pages.length === source.views, "Unknown reference");
  requireThat(!query.size || query.size === 1 && query.has("view"), "Use one reference view");
  const view = query.get("view") ?? source.pages[0].key;
  const overlay = id === "alpha-phone" && ["menu", "inquiry", "data"].includes(view);
  const selected = overlay ? view === "data" ? "security" : "alpha" : view;
  const row = source.pages.find(item => item.key === selected);
  requireThat(row && hash(row.html) === row.hash && !/url\(|@import|<\/style/i.test(source.style), "Unavailable reference");
  requireThat(!/<(?:script|iframe|object|embed|base|style|link)\b|\s(?:src|srcset|action|formaction|on\w+)=|href="(?!\/(?!\/)|#)/i.test(row.html),
    "Reference must stay local");
  const root = "/" + id + "/";
  const controls = `<form action="${root}reference" id="lab-sections" method="get"></form>
    <div id="qa-tools" role="region" aria-label="Offline reference" data-reference="${row.hash}" ${bind}>
      <strong>AutoGTM QA · ${id === "alpha-phone" ? "Public snapshot" : "Local prerender"}</strong>
      <a href="${root}home" ${bind}>Return to workspace</a>
    </div>`;
  const style = `<meta name="robots" content="noindex,nofollow">
    <style>${source.style}
    *,*::before,*::after{animation:none!important;transition:none!important}
    #qa-tools{display:flex;position:fixed;left:50%;bottom:6px;transform:translateX(-50%);width:max-content;
      z-index:20000;gap:.6rem;align-items:center;max-width:98vw;border-radius:7px;padding:.45rem .75rem;
      color:white;background:#102e30;font:12px/1.4 system-ui,sans-serif;box-shadow:0 2px 12px #162c3826}
    #qa-tools a,#qa-continue{font-weight:650;text-decoration:underline;text-underline-offset:2px}
    #qa-tools a{color:#d5f6c0}#contact form button[disabled]{display:none}
    dialog[open]{display:block;position:fixed;z-index:10000;inset:0;margin:auto;max-height:85svh;overflow:auto}
    body:has(dialog[open])::before{content:"";position:fixed;inset:0;z-index:9999;background:#05103975}
    @media(max-width:600px){#qa-tools{font-size:10px;bottom:0}.foot{bottom:34px!important}}
    ${backdrop(row)}</style>`;
  let body = row.html.replaceAll('data-qa-nav=""', () => bind)
    .replace(/<p class="destination">.*?<\/p>/, () => `<p class="destination"><a id="qa-continue" href="${root}compose/enterprise" ${bind}>Review fictional inquiry</a></p>`)
    .replace("This form sends an email to the Alpha team.", "These sample fields are locked. No email will be sent.")
    .replace("</head>", () => style + "</head>")
    .replace("</body>", () => controls + "</body>");
  if (view === "menu") {
    body = body.replace('<nav id="navigation"', '<nav class="open" id="navigation"')
      .replace('aria-expanded="false"', 'aria-expanded="true"').replace('value="menu"', 'value="alpha"');
  }
  if (view === "inquiry" || view === "data") {
    const key = view === "inquiry" ? "contact" : "data";
    body = body.replace('id="' + key + '">', 'id="' + key + '" open>')
      .replace("<header", "<header inert").replace("<main", "<main inert");
  }
  return body;
}
