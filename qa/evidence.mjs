import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import puppeteer from "puppeteer-core"
import { readEntry } from "./entry-controls.mjs"

const {values} = parseArgs({options:{from:{type:"string"},record:{type:"boolean"}}})
const digest = bytes => createHash("sha256").update(bytes).digest("hex")
const read = path => JSON.parse(readFileSync(path,"utf8"))
const profiles = read(new URL("../research/profiles.json",import.meta.url))
const measured = new URL("../research/control-paths.json",import.meta.url)
const retained = values.record ? {} : read(measured)
const attrs = ["id","class","role","type","name","title","tabindex","data-testid","data-test-id","data-e2e","aria-label","aria-expanded","aria-autocomplete","aria-haspopup","aria-controls","placeholder","alt","autocomplete"]
const allowed = (k,v) => attrs.includes(k) && typeof v === "string" && v.length < 500 && !/@|https?:|[a-z0-9_-]{70,}/i.test(v)
if (values.record && !values.from) throw new Error("Recording requires --from with the public reference directory.")

function validate(records, size) {
  const index = new Set([-1])
  for (const record of records) {
    const {node,tag,par,attributes,ordinal} = record
    assert.ok(Number.isSafeInteger(node) && node >= 0 && node < size && !index.has(node))
    assert.ok(index.has(par) && par < node && (node === 0) === (par === -1))
    assert.ok(Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal < size)
    assert.match(tag,/^[a-z][a-z0-9-]*$/)
    assert.doesNotMatch(tag,/^(script|style|link|base|meta|frame|iframe|object|embed|template|applet|noscript)$/)
    for (const [key,value] of Object.entries(attributes)) assert.ok(allowed(key,value),key)
    index.add(node)
  }
}

async function extract(page,key,capture,checks) {
  const base = resolve(values.from,key)
  let data
  if (capture.entry) {
    const entry = readEntry(base)
    assert.deepEqual({site:capture.site,...entry.summary},capture)
    data = entry.data
    const headings = checks.filter(c => c.label && /^h[12]$/.test(c.tag))
    if (headings.length) {
      const html = readFileSync(resolve(base,"rendered.html.txt"),"utf8")
      const labels = await page.evaluate(({html,headings}) => {
        const doc = new DOMParser().parseFromString(html,"text/html")
        return headings.map(c => doc.querySelector(c.selector)?.textContent?.trim())
      },{html,headings})
      for (const [i,heading] of headings.entries()) data[heading.node].text = labels[i]
    }
  } else {
    const raw = readFileSync(base + ".json")
    assert.equal(digest(raw),capture.sha256,key + " DOM digest")
    assert.equal(digest(readFileSync(base + ".png")),capture.screen,key + " public screenshot digest")
    assert.deepEqual({site:capture.site,...read(base + "-summary.json"),viewport:[1440,900]},capture)
    data = JSON.parse(raw)
  }
  assert.equal(data.length,capture.nodes)
  const targets = new Map(checks.map(item => [item.node,item]))
  const keep = new Set()
  for (const item of checks) {
    for (let node=item.node; node>=0 && !keep.has(node); node=data[node].par) {
      assert.ok(data[node].par < node)
      keep.add(node)
    }
  }
  const order = new Map()
  const full = data.map((source,node) => {
    const {par,tag,box} = source
    const ordinal = order.get(par) ?? 0
    order.set(par,ordinal+1)
    const attributes = Object.fromEntries(Object.entries(source).filter(([k,v]) => allowed(k,v)))
    return {node,par,ordinal,tag,attributes,visible:!!box}
  })
  const records = full.filter(({node}) => keep.has(node)).map(item => {
    const check = targets.get(item.node)
    const row = data[item.node]
    const attributes = Object.fromEntries(Object.entries(item.attributes).filter(([key]) =>
      ["class","role","id","type","tabindex","data-testid","data-test-id","data-e2e"].includes(key) ||
      Object.hasOwn(check?.attrs ?? {},key) || checks.some(c => c.selector.includes("[" + key + "=") || c.selector.includes("[" + key + "]")) || (key === "aria-label" && !!check?.creatorLabel)))
    const minimal = {...item,attributes}
    if (check) {
      minimal.size = row.box.slice(2)
      if (check.attrs?.["data-e2e"] === "user-title" && key === "tt-public") minimal.publicName = row.text
      if (check.label) minimal.label = row.text === check.label ? row.text : row["aria-label"] ?? row.text
    }
    return minimal
  })
  return {records,full}
}

async function selectors(page,records,checks) {
  return page.evaluate(({records,checks}) => {
    const doc = document.implementation.createHTMLDocument("")
    const nodes = new Map()
    const order = new Map()
    const ids = new Map()
    for (const {node,par,ordinal,tag,attributes,visible} of records) {
      const el = doc.createElement(tag)
      for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,value)
      nodes.set(node,el)
      if (visible) ids.set(el,node)
      if (par < 0) continue
      const parent = nodes.get(par)
      const n = order.get(par) ?? 0
      if (ordinal < n || ordinal-n > 5000) throw new Error("Invalid sibling index.")
      for (let i=n; i<ordinal; i++) parent.append(doc.createElement("x-omitted"))
      parent.append(el)
      order.set(par,ordinal+1)
    }
    return checks.map(entry => [...nodes.get(0).querySelectorAll(entry.selector)]
      .filter(el => ids.has(el)).map(el => ids.get(el)))
  },{records,checks})
}

const browser = await puppeteer.launch({...(process.env.CHROME ? {executablePath:process.env.CHROME} : {channel:"chrome"}),timeout:150000,protocolTimeout:150000})
try {
  const page = await browser.newPage()
  const network = []
  await page.setRequestInterception(true)
  page.on("request",r => { network.push(r.resourceType()); return r.abort() })
  const errors = []
  let tested = 0
  for (const [key,capture] of Object.entries(profiles.captures)) {
    assert.match(key,/^[a-z][a-z-]+$/)
    const checks = profiles.controls[capture.site].filter(c => c.capture === key)
    assert.ok(checks.length > 0)
    const observation = values.from ? await extract(page,key,capture,checks) : retained[key]
    const {records,full} = observation
    validate(records,capture.nodes)
    const matched = await selectors(page,records,checks)
    const observed = full ? await selectors(page,full,checks) : observation.observed
    assert.equal(observed.length,checks.length)
    for (const [i,check] of checks.entries()) {
      const {node,tag,slot,size,label} = check
      const record = records.find(r => r.node === node)
      const why = key + " " + slot + " #" + node
      if (!observed[i].includes(node) || !matched[i].includes(node)) errors.push({why,selector:check.selector,original:observed[i].slice(0,5),subset:matched[i].slice(0,5)})
      assert.equal(record.tag,tag,why)
      assert.deepEqual(record.size,size,why)
      for (const [k,v] of Object.entries(check.attrs ?? {})) assert.equal(record.attributes[k],v,why+" "+k)
      if (check.creatorLabel) {
        const creator = records.find(r => r.attributes["data-e2e"] === "user-title")
        assert.ok(creator)
        assert.equal(record.attributes["aria-label"],check.creatorLabel.replace("{creator}",creator.publicName))
      }
      if (label && record.label !== label && record.attributes["aria-label"] !== label) errors.push({why,expected:label,observed:record.label})
    }
    const result = {sha256:capture.sha256,records,observed}
    if (values.record) retained[key] = result
    else assert.deepEqual(result,retained[key],key+" reference changed")
    tested += checks.length
    process.stdout.write(key + " · " + checks.length + " checks · " + records.length + " retained nodes\n")
  }
  assert.deepEqual(network,[])
  assert.deepEqual(errors,[])
  assert.deepEqual(Object.keys(retained).sort(),Object.keys(profiles.captures).sort())
  if (values.record) writeFileSync(measured,JSON.stringify(retained,null,2) + "\n")
  process.stdout.write(tested + " public selectors verified offline in Chrome.\n")
} finally {
  await browser.close()
}
