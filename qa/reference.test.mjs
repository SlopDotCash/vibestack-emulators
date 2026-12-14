// spec/index.md, "Story: Find and select"
import { createHash, randomInt } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { gzipSync } from "node:zlib"
import puppeteer from "puppeteer-core"
import { expect, test } from "vitest"
import { compareControls, coverage, examples, primary, selectorDigest, summarize } from "./observations.mjs"

const profiles = JSON.parse(readFileSync(new URL("../research/profiles.json",import.meta.url),"utf8"))
const hash = bytes => createHash("sha256").update(bytes).digest("hex")

test("the 17 primary pages only compare controls recorded at their own entry and URL", () => {
  expect(new Set(primary.map(page => page.id)).size).toBe(17)
  const owners = [...primary,...examples]
  for (const [key,capture] of Object.entries(profiles.captures)) {
    const pages = owners.filter(page => page.selectors.some(check => check.capture === key))
    expect(pages.map(page => page.id)).toEqual([capture.entry ?? key])
    expect(pages[0].url).toBe(capture.url)
    const planned = pages[0].selectors.filter(row => row.capture === key)
    const recorded = profiles.controls[capture.site].filter(row => row.capture === key)
    expect(planned.map(c => c.selector)).toEqual(recorded.map(c => c.selector))
  }
  expect(primary.flatMap(p => p.selectors).length).toBeGreaterThanOrEqual(35)
  const watch = examples.find(p => p.id === "yt-watch")
  expect(new Set(watch.selectors.map(c => c.capture))).toEqual(new Set(["yt-watch","yt-idle"]))
  expect(primary.find(p => p.id === "youtube").selectors.every(c => c.capture === "home-youtube")).toBe(true)
  expect(coverage([],{})).toMatchObject({status:"unprofiled",checked:0})
})

test("fresh Chrome comparisons report visible tag and attribute matches, drift, and missing controls safely", async () => {
  const browser = await puppeteer.launch({...(process.env.CHROME ? {executablePath:process.env.CHROME} : {channel:"chrome"}),
    timeout:150000,protocolTimeout:120000})
  const base = resolve(import.meta.dirname,"../.cache/public")
  const root = join(base,"0000-00-00T00-00-00-" + randomInt(1_000_000_000) + "Z")
  try {
    const page = await browser.newPage()
    const requests = []
    await page.setRequestInterception(true)
    page.on("request",request => { requests.push(request.resourceType()); return request.abort() })
    const landing = primary.find(p => p.id === "wikipedia")
    await page.setContent('<form id="searchform"><button type="button" class="cdx-button cdx-search-input__end-button">Go</button></form>' +
      '<button hidden>Hidden</button><input type="email" disabled><div id="movie_player"><button class="ytp-play-button" aria-label="Play (k)">Play</button></div>')
    const checks = [
      {selector:"#searchform button",slot:"drift",tag:"button",attrs:{title:"Search"}},
      {selector:"#searchform",slot:"tag",tag:"div"},
      {selector:"button[hidden]",slot:"hidden",tag:"button"},
      {selector:"input",slot:"sensitive",tag:"input"},
      {selector:".ytp-play-button",slot:"player",tag:"button",variant:"paused"},
      {selector:".ytp-pause-button",slot:"pause",tag:"button",variant:"playing"}
    ]
    const comparison = await page.evaluate(compareControls,checks)
    expect(comparison.map(c => c.changed)).toEqual([["title"],["tag"],["missing"],["missing"],[],["missing"]])
    expect(comparison[3].visible).toBe(0)
    const state = {status:"public",outline:"recorded",comparison}
    expect(coverage(checks,state)).toEqual({status:"compared",planned:6,checked:5,matched:1,alternate:1})
    expect(coverage(checks,{...state,status:"blocked"})).toMatchObject({status:"unavailable",checked:0})
    expect(coverage(checks,{...state,comparison:undefined})).toMatchObject({status:"unmeasured",checked:0})
    expect(coverage(checks.slice(1),state)).toMatchObject({status:"stale",checked:0})
    const updated = checks.map(check => ({...check,attrs:{role:"link"}}))
    expect(coverage(updated,{...state,selectorDigest:selectorDigest(checks)})).toMatchObject({status:"stale",checked:0})
    const rows = await page.evaluate(compareControls,landing.selectors)
    const button = rows.find(r => r.slot === landing.selectors[0].slot)
    expect(button).toMatchObject({capture:"home-wikipedia",visible:1,matches:1,changed:[]})
    const markup = await page.$eval("#searchform",form => form.outerHTML)
    const screenshot = await page.screenshot({type:"png"})
    const frame = JSON.stringify(await page.evaluate(() => ({
      nodes:[...document.querySelectorAll("#searchform, #searchform button")].map((el,i) =>
        ({tag:el.localName,parent:i-1,control:el.matches("button")})),
      viewport:[innerWidth,innerHeight]
    })))
    mkdirSync(base,{recursive:true,mode:0o700})
    mkdirSync(root,{mode:0o700})
    try {
      const dir = join(root,landing.id)
      mkdirSync(dir,{mode:0o700})
      const trace = {id:landing.id,url:landing.url,status:"public",httpStatus:200,comparison:rows,
        selectorDigest:selectorDigest(landing.selectors),outline:hash(frame),sanitizedMarkup:hash(markup),screenshot:hash(screenshot)}
      for (const [name,data] of Object.entries({"observation.json":JSON.stringify(trace),"resources.json":"[]",
        "elements.json.gz":gzipSync(frame),"screen.png":screenshot,"rendered.html.txt":markup})) {
        writeFileSync(join(dir,name),data,{mode:0o600})
      }
      expect(summarize(root)[0].selectorCoverage).toMatchObject({status:"compared",matched:1})
      expect(readFileSync(join(root,"index.html"),"utf8")).toContain("1 of " + rows.length + " recorded selectors match")
      expect(readFileSync(join(root,"observations.json"),"utf8")).toContain("home-wikipedia")
    } finally { rmSync(root,{recursive:true,force:true}) }
    expect(requests).toEqual([])
  } finally { await browser.close() }
},150000)
