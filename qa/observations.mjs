import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { resolve, join, relative, isAbsolute } from "node:path"
import { gunzipSync } from "node:zlib"

const base = resolve(import.meta.dirname,"../.cache/public")
const profiles = JSON.parse(readFileSync(new URL("../research/profiles.json",import.meta.url),"utf8"))
const captures = Object.entries(profiles.captures)
function controls(id,site,url) {
  const matches = new Set(captures.filter(([key,page]) =>
    (page.entry ?? key) === id && page.site === site && page.url === url).map(([key]) => key))
  return (profiles.controls[site] ?? []).filter(c => matches.has(c.capture))
    .map(({capture,selector,slot,attrs,tag,variant}) => ({capture,selector,slot,attrs,tag,variant}))
}
const sites = JSON.parse(readFileSync(new URL("../research/public-surfaces.json",import.meta.url),"utf8")).sites
export const primary = sites.map(page => ({...page,selectors:controls(page.id,page.id,page.url)}))
export const examples = captures.filter(([,page]) => !page.entry).map(([id,page]) => ({
  id,url:page.url,scope:"Additional public " + page.site + " page. Compare visible selectors to the recorded sample.",
  selectors:controls(id,page.site,page.url)
}))
const sources = [...primary,...examples]
const hash = data => createHash("sha256").update(data).digest("hex")
export const selectorDigest = checks => hash(JSON.stringify(checks))

export function compareControls(checks) {
  return checks.map(({capture,selector,slot,tag,attrs,variant}) => {
    const visible = [...document.querySelectorAll(selector)].filter(el => {
      if (el.matches('input[type="hidden"],input[type="password"],input[type="email"],input[type="tel"],[autocomplete*="password" i],[autocomplete*="one-time-code" i]')) return false
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === "visible"
    })
    const matches = visible.filter(el => el.localName === tag &&
      Object.entries(attrs ?? {}).every(([name,value]) => el.getAttribute(name) === value))
    const differences = visible.map(el => {
      const changed = Object.keys(attrs ?? {}).filter(name => el.getAttribute(name) !== attrs[name])
      if (el.localName !== tag) changed.unshift("tag")
      return changed
    }).sort((a,b) => a.length - b.length)
    const player = variant && (document.querySelector('#movie_player .ytp-play-button[aria-label="Play (k)"]') ? "paused"
      : document.querySelector('#movie_player .ytp-play-button[aria-label="Pause (k)"]') ? "playing" : "unknown")
    return {capture,slot,selector,visible:visible.length,matches:matches.length,changed:differences[0] ?? ["missing"],
      ...(variant ? {variant,player,alternate:player !== "unknown" && player !== variant} : {})}
  })
}

export function coverage(selectors,trace) {
  const planned = selectors.length
  const pending = status => ({status,planned,checked:0,matched:0,alternate:0})
  if (!planned) return pending("unprofiled")
  if (trace.status !== "public" || !trace.outline) return pending("unavailable")
  const rows = trace.comparison
  if (!Array.isArray(rows)) return pending("unmeasured")
  if (trace.selectorDigest !== undefined && trace.selectorDigest !== selectorDigest(selectors)) return pending("stale")
  if (rows.length !== planned || rows.some((row,i) => {
    const expected = selectors[i]
    return !row || !Number.isSafeInteger(row.visible) || !Number.isSafeInteger(row.matches) ||
      row.matches < 0 || row.matches > row.visible || row.selector !== expected.selector || row.slot !== expected.slot ||
      (row.capture && row.capture !== expected.capture) || row.variant !== expected.variant
  })) return pending("stale")
  const active = rows.filter(c => !c.alternate)
  const matched = active.filter(c => c.matches > 0).length
  return {status:"compared",planned,checked:active.length,matched,alternate:planned-active.length}
}

const esc = text => String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
const selectors = {
  craigslist: ["placeholder","search craigslist"],
  google: ["name","q"],
  instacart: ["id","search-bar-input"],
  taskrabbit: ["id","home-search-bar"],
  wikipedia: ["id","searchInput"],
  youtube: ["name","search_query"],
  uber: ["id","rv-pudo-select-drop0"],
  spotify: ["data-testid","search-input"],
  x: ["data-testid","SearchBox_Search_Input"]
}
function fieldFrom(nodes,id) {
  const pair = selectors[id]
  if (!pair) return
  const item = nodes.find(n => n.control && ["input","textarea"].includes(n.tag) && n.attrs?.[pair[0]] === pair[1])
  if (!item) return
  const ancestors = []
  let next = nodes[item.parent]
  while (next?.tag === "div" && ancestors.length < 3) {
    const {id:identifier, "class":name, "data-testid":testid} = next.attrs ?? {}
    ancestors.push({id:identifier,class:name,"data-testid":testid})
    next = nodes[next.parent]
  }
  return {tag:item.tag,attrs:item.attrs,ancestors,size:item.box.slice(2),fontSize:item.css[2],lineHeight:item.css[4]}
}
export function summarize(folder) {
  const root = resolve(folder)
  const sub = relative(base,root)
  if (!sub || sub.startsWith("..") || isAbsolute(sub) || !/^[\dTZ-]+$/.test(sub)) throw new Error("Expected a timestamp directory under .cache/public")
  const evidence = []
  const cards = []
  for (const {id,url,scope,selectors} of sources) {
    const dir = join(root,id)
    if (!existsSync(join(dir,"observation.json"))) continue
    const read = name => readFileSync(join(dir,name))
    const trace = JSON.parse(read("observation.json"))
    assert.equal(trace.id,id)
    assert.equal(trace.url,url)
    const { at,browser,status,httpStatus,document:documentDigest,outline,sanitizedMarkup,screenshot } = trace
    const summary = {id,url,at,browser,status,httpStatus,documentDigest,outline,sanitizedMarkup,screenshot}
    let preview = ""
    if (outline) {
      const raw = gunzipSync(read("elements.json.gz"))
      assert.equal(hash(raw),outline)
      assert.equal(hash(read("rendered.html.txt")),sanitizedMarkup)
      assert.equal(hash(read("screen.png")),screenshot)
      const {nodes,viewport} = JSON.parse(raw)
      const resources = JSON.parse(read("resources.json"))
      if (documentDigest) assert.ok(resources.some(r => r.type === "document" && r.sha256 === documentDigest))
      Object.assign(summary,{
        viewport,elements:nodes.length,controls:nodes.filter(n => n.control).length,
        scripts:resources.filter(r => r.type === "script" && r.sha256).length,
        stylesheets:resources.filter(r => r.type === "stylesheet" && r.sha256).length,
        field:fieldFrom(nodes,id)
      })
      preview = `<a href="${id}/screen.png"><img loading="lazy" alt="Public ${id} page in Chrome" src="${id}/screen.png"></a>
        <p>${summary.elements} elements · ${summary.controls} visible controls · ${summary.scripts} script hashes</p>
        <p class="links"><a href="${id}/rendered.html.txt">Sanitized HTML</a><a href="${id}/resources.json">Asset hashes</a><a href="${id}/elements.json.gz">DOM data</a></p>`
    }
    const score = coverage(selectors,trace)
    summary.selectorCoverage = score
    if (trace.selectorDigest) summary.selectorDigest = trace.selectorDigest
    if (score.status === "compared") {
      summary.comparison = trace.comparison
      const missing = trace.comparison.filter(c => !c.alternate && !c.matches)
      const variant = trace.comparison.find(c => c.player)?.player
      preview += `<p>${score.matched} of ${score.checked} recorded selectors match visible elements and their recorded attributes.${variant ? " Player state · " + esc(variant) + ". " + score.alternate + " checks belong to the other state." : ""}</p>`
      if (missing.length) preview += `<ul>${missing.map(c => "<li>" + esc(c.slot) + (c.changed ? " · " + esc(c.changed.join(", ")) : "") + "</li>").join("")}</ul>`
    } else {
      const messages = {
        unprofiled:"No recorded selectors correspond to this page.",
        unavailable:"No usable public page was captured for comparison.",
        unmeasured:"This capture did not measure the recorded selectors.",
        stale:"The recorded selector list has changed since this capture."
      }
      preview += "<p>" + messages[score.status] + "</p>"
    }
    evidence.push(summary)
    cards.push(`<article><h2>${id} <small>${esc(status)} · ${esc(httpStatus ?? "no HTTP status")}</small></h2>
      <p>${esc(scope)}</p>${preview}<small>${esc(at)}</small></article>`)
  }
  if (!cards.length) throw new Error("No reference observations found")
  writeFileSync(join(root,"observations.json"),JSON.stringify(evidence,null,2)+"\n",{mode:0o600})
  writeFileSync(join(root,"index.html"),`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>Public Chrome references</title><style>
  body{font:16px/1.5 system-ui,sans-serif;color:#162936;background:#f3f5f7;margin:auto;padding:4vw;max-width:1500px}
  main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(390px,100%),1fr));gap:20px}article{padding:20px;background:white;border-radius:16px}
  img{display:block;width:100%;height:auto;border:1px solid #d5dde2}h2{margin:0;display:flex;align-items:center;justify-content:space-between;gap:10px}
  a{color:#055c78}small{font-size:13px;color:#5d6f7c;font-weight:500}.links{display:flex;gap:20px;flex-wrap:wrap}
  </style></head><body><h1>Public Chrome references</h1><p>Local evidence from fresh sessions. Screenshots show the anonymous page at capture time. Scope notes can include additional manual observations of public pages. Live scripts, credentials, cookies and active links are excluded from the HTML samples.</p>
  <p><a href="observations.json">View measurements</a></p><main>${cards.join("")}</main></body></html>`,{mode:0o600})
  return evidence
}

if (import.meta.main) {
  const samples = summarize(process.argv[2])
  process.stdout.write("Reviewed " + samples.length + " public page observations. See " + join(process.argv[2],"index.html") + "\n")
}
