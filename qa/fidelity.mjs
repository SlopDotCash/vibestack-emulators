// spec/index.md, "Story: Enter a simulation"
// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Exchange messages"
// spec/index.md, "Story: Participate on a site"
import assert from "node:assert/strict"
import { readFileSync, mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import puppeteer from "puppeteer-core"
import { startTwins } from "../src/server.ts"

const read = name => JSON.parse(readFileSync(new URL("../research/" + name + ".json",import.meta.url),"utf8"))
const observations = read("observations")
const profiles = read("profiles")
const sources = read("public-surfaces").sites
const root = resolve(import.meta.dirname,"../dist")
const original = new Map(observations.map(row => [row.id,row]))
const report = []
const issues = []
function fieldCheck(item) {
  const measured = item.field
  if (!measured) return
  const observed = profiles.fields[item.id]
  const attrs = {...measured.attrs,...observed?.attrs}
  const ancestors = [...measured.ancestors]
  if (observed?.ancestor) ancestors[observed.ancestor.index] = observed.ancestor.attrs
  return {...measured,attrs,ancestors,source:observed ? "Chrome profile + anonymous" : "anonymous"}
}
function fieldContract(id) {
  const item = original.get(id)
  return fieldCheck(item) ?? profiles.fields[id]
}
async function measure(page,selector,levels,keyboardOnly = false) {
  return page.evaluate(({selector,levels,keyboardOnly}) => {
    const nodes = [...document.querySelectorAll(selector)].filter(el => {
      const {width,height} = el.getBoundingClientRect()
      return width > 0 && height > 0 && getComputedStyle(el).visibility !== "hidden"
    })
    const el = nodes[0]
    if (!el) return {count:0}
    function element(node) {
      const attrs = Object.fromEntries([...node.attributes].filter(a =>
        !["value","action","href","src","style"].includes(a.name)).map(a => [a.name,a.value]))
      return {tag:node.localName,attrs}
    }
    const ancestors = []
    let next = el.parentElement
    for (let n=0;n<levels && next;n++,next=next.parentElement) ancestors.push(element(next))
    const box = el.getBoundingClientRect()
    const css = getComputedStyle(el)
    const targets = nodes.filter(node => node.matches('button,input,select,textarea,a[href],[role=button],[role=link],[role=tab],[role=menuitem]'))
    const failed = []
    const positions = new Map()
    for (const [index,node] of targets.entries()) {
      if (node.matches(":disabled,[aria-disabled=true]") || node.closest("[inert]")) {
        failed.push({index,reason:"inactive"})
        continue
      }
      if (keyboardOnly) {
        node.focus({preventScroll:true})
        if (node.tabIndex < 0 || document.activeElement !== node) failed.push({index,reason:"focus"})
        node.blur()
        continue
      }
      for (let parent=node.parentElement;parent;parent=parent.parentElement) {
        if (!positions.has(parent) && (parent.scrollWidth > parent.clientWidth || parent.scrollHeight > parent.clientHeight))
          positions.set(parent,[parent.scrollLeft,parent.scrollTop])
      }
      node.scrollIntoView({behavior:"instant",block:"center",inline:"center"})
      const {x,y,width,height} = node.getBoundingClientRect()
      const target = document.elementFromPoint(x + width/2,y + height/2)
      if (!node.contains(target)) failed.push({index,reason:"covered",hit:target?.localName,id:target?.id})
    }
    for (const [parent,[left,top]] of positions) parent.scrollTo({behavior:"instant",left,top})
    return {count:nodes.length,...element(el),ancestors,interaction:{method:keyboardOnly ? "keyboard" : "pointer",tested:targets.length,failed},controlText:el.localName === "button" ? el.innerText.trim() : undefined,
      label:el.getAttribute("aria-label") || el.innerText?.trim() || el.getAttribute("placeholder"),
      size:[box.width,box.height],fontSize:css.fontSize,lineHeight:css.lineHeight}
  },{selector,levels,keyboardOnly})
}
function compare(row,slot,actual,reference) {
  const failures = []
  const differences = []
  function expect(field,original,local) {
    if (original !== local) failures.push({field,expected:original,actual:local ?? null})
  }
  if (reference.many) {
    if (!actual.count) failures.push({field:"count",expected:"positive",actual:actual.count})
  } else expect("count",1,actual.count)
  if (actual.interaction?.failed.length) failures.push({field:actual.interaction.method,blocked:actual.interaction.failed})
  if (reference.tag) expect("tag",reference.tag,actual.tag)
  if (reference.label) expect("label",reference.label,actual.label)
  for (const [attr,value] of Object.entries(reference.attrs ?? {})) expect(attr,value,actual.attrs?.[attr])
  for (const [i,fields] of (reference.ancestors ?? []).entries()) {
    const here = actual.ancestors?.[i]
    expect("parent " + i,"div",here?.tag)
    for (const [attr,value] of Object.entries(fields)) expect("parent " + i + " " + attr,value,here?.attrs?.[attr])
  }
  for (const key of ["size","fontSize","lineHeight"]) {
    if (reference[key] && JSON.stringify(reference[key]) !== JSON.stringify(actual[key])) {
      differences.push({field:key,observed:reference[key],local:actual[key]})
    }
  }
  const extras = Object.keys(actual.attrs ?? {}).filter(key => !Object.hasOwn(reference.attrs ?? {},key))
  const evidence = reference.capture
    ? {capture:reference.capture,node:reference.node,stage:reference.stage,selector:reference.selector} : {}
  row.controls.push({slot,source:reference.source,...evidence,failures,differences,extraAttributes:extras,actual})
  if (failures.length) issues.push({site:row.id,slot,failures})
}

async function inspectClassifieds(page,row) {
  const directory = read("classified-directory")
  assert.equal(directory.source,profiles.captures["home-craigslist"].sha256)
  const actual = await page.evaluate(() => {
    const names = (parent,selector) => Array.from(parent.querySelectorAll(selector),node => node.innerText.trim())
    const sections = [...document.querySelectorAll("div.categories > div")].map(panel =>
      [...panel.querySelectorAll(":scope > div.cl-link-table")].map(table => {
        const first = table.querySelector(":scope > a[tabindex='0']:first-child")
        return {node:Number(table.dataset.section),icon:first.querySelector(".emoji").innerText,
          title:first.querySelector(".label").innerText,heading:first.className,
          links:[...table.querySelectorAll(":scope > div.link-container > div.column")].map(column =>
            names(column,':scope > a.cl-app-anchor.text-only[tabindex="0"][data-quint="search"] > .label'))}
      }))
    return {sections,areas:names(document,".cl-subareas > button"),nearby:names(document,"#nearby > a.cl-app-anchor")}
  })
  assert.deepEqual(actual,{sections:directory.sections,areas:directory.areas,nearby:directory.nearby})
  const links = actual.sections.flatMap(panel => panel.flatMap(table => table.links.flat()))
  assert.equal(links.length,184)
  row.directory = {headings:directory.sections.flat().length,categoryLinks:links.length,areas:actual.areas.length,nearby:actual.nearby.length}
}

async function inspect(page,site,origin) {
  const {id} = site
  const ref = original.get(id)
  const row = {id,url:sources.find(s => s.id === id).publicPage ?? ref.url,
    anonymousPage:ref.status,anonymousControls:ref.controls ?? null,controls:[],wholePageParity:"unverified"}
  report.push(row)
  const route = "?run=markup"
  const action = async data => {
    const result = await fetch(origin + site.apiPath + "/actions" + route,{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)
    })
    assert.equal(result.status,200,id + " " + data.action)
    return result.json()
  }
  const show = async () => {
    const response = await page.goto(origin + site.path + route,{waitUntil:"load"})
    assert.equal(response.status(),200)
    assert.equal(await page.$("input[type=password],input[autocomplete=one-time-code]"),null)
    assert.equal(await page.$eval(".bar strong",node => node.innerText),"Local simulation")
  }
  const checks = async stage => {
    for (const anchor of profiles.controls[id] ?? []) {
      if (anchor.stage !== stage) continue
      const original = await measure(page,anchor.selector,0,anchor.keyboardOnly)
      if (anchor.creatorLabel) {
        assert.equal(id,"tiktok")
        assert.equal(anchor.slot,"follow")
        assert.equal(original.controlText,anchor.label)
        const author = state.results[0].author
        compare(row,anchor.slot,original,{...anchor,label:anchor.creatorLabel.replace("{creator}",author)})
        continue
      }
      if (!anchor.adapter) {
        compare(row,anchor.slot,original,anchor)
        continue
      }
      assert.equal(id,"taskrabbit")
      assert.equal(anchor.slot,"search submit")
      compare(row,anchor.slot,original,anchor)
      assert.equal((await measure(page,anchor.adapter.selector,0)).count,0)
      const field = page.locator("#home-search-bar")
      await field.fill("assembly")
      assert.equal((await measure(page,anchor.selector,0)).count,0)
      const adapted = await measure(page,anchor.adapter.selector,0)
      const typed = {id,controls:[]}
      compare(typed,"populated search submit",adapted,{...anchor,attrs:{type:"submit"}})
      row.controls.at(-1).adaptation = {
        when:"nonempty query",publicSelector:anchor.selector,publicMatch:false,...anchor.adapter,
        actual:adapted,differences:typed.controls[0].differences,failures:typed.controls[0].failures
      }
      await page.keyboard.press("End")
      await page.keyboard.down("Shift")
      await page.keyboard.press("Home")
      await page.keyboard.up("Shift")
      await page.keyboard.press("Backspace")
      assert.equal((await measure(page,anchor.selector,0)).count,1)
    }
  }
  await action({action:"signIn"})
  const state = await action({action:"verify",approved:true})
  await show()
  await checks("home")
  if (id === "craigslist") await inspectClassifieds(page,row)
  const measured = fieldContract(id)
  if (measured) {
    if (id === "wikipedia") {
      await action({action:"search",q:"solar"})
      await show()
    }
    const selector = 'form[role="search"] ' + measured.tag + ':not([type="hidden"]):not([type="submit"])'
    const actual = await measure(page,selector,measured.ancestors.length)
    compare(row,"search field",actual,measured)
    await checks("search")
  }
  if (profiles.controls[id]?.some(c => c.stage === "results")) {
    await action({action:"search", q:"solar system"})
    await show()
    await checks("results")
  }
  for (const [stage,actionName] of [["item","selectItem"],["play","play"],["profile","profile"]]) {
    if (!profiles.controls[id]?.some(c => c.stage === stage)) continue
    await action({action:actionName,item:state.results[0].id})
    await show()
    await checks(stage)
  }
  await action({action:"reset"})
  process.stdout.write(id + " · " + row.controls.length + " public control checks · whole page unverified\n")
}

const server = await startTwins({port:0})
let browser
try {
  const {sites} = await (await fetch(server.origin + "/api/catalog")).json()
  assert.equal(sites.length,17)
  assert.deepEqual(sites.map(s => s.id).sort(),[...original.keys()].sort())
  assert.deepEqual(sites.map(s => s.id).sort(),sources.map(s => s.id).sort())
  for (const name of [...Object.keys(profiles.fields),...Object.keys(profiles.controls)]) assert.ok(original.has(name))
  const seen = new Set()
  for (const [site,controls] of Object.entries(profiles.controls)) {
    for (const anchor of controls) {
      if (!anchor.capture) continue
      const capture = profiles.captures[anchor.capture]
      assert.equal(capture.site,site)
      assert.ok(Number.isInteger(anchor.node) && anchor.node >= 0 && anchor.node < capture.nodes)
      assert.ok(anchor.size.length === 2 && anchor.size.every(n => Number.isFinite(n) && n > 0))
      const key = anchor.capture + "/" + anchor.node
      assert.ok(!seen.has(key),"Duplicate public node " + key)
      seen.add(key)
    }
  }
  for (const [name,capture] of Object.entries(profiles.captures)) {
    assert.equal(capture.status,200)
    assert.equal(new URL(capture.url).protocol,"https:")
    assert.match(capture.sha256,/^[a-f0-9]{64}$/)
    assert.match(capture.screen,/^[a-f0-9]{64}$/)
    assert.deepEqual(capture.viewport,[1440,900])
    assert.ok(profiles.controls[capture.site].some(c => c.capture === name))
  }
  browser = await puppeteer.launch({...(process.env.CHROME ? {executablePath:process.env.CHROME} : {channel:"chrome"}),timeout:150000,protocolTimeout:120000})
  const page = await browser.newPage()
  await page.setViewport({width:1440,height:900,deviceScaleFactor:1})
  page.setDefaultTimeout(90000)
  const errors = []
  page.on("pageerror",err => errors.push(err.message))
  await page.setRequestInterception(true)
  page.on("request",req => {
    if (new URL(req.url()).origin === server.origin || req.url().startsWith("data:image/svg+xml")) return req.continue()
    errors.push("Unexpected network activity")
    return req.abort()
  })
  for (const site of sites) await inspect(page,site,server.origin)
  const controls = report.flatMap(row => row.controls)
  const counts = {sites:report.length,sitesWithChecks:report.filter(r => r.controls.length).length,fields:controls.filter(c => c.slot === "search field").length,
    controls:controls.length,archivedNodes:seen.size,
    pointerTargets:controls.reduce((n,c) => n + (c.actual.interaction?.method === "pointer" ? c.actual.interaction.tested : 0),0),
    keyboardTargets:controls.reduce((n,c) => n + (c.actual.interaction?.method === "keyboard" ? c.actual.interaction.tested : 0),0),
    documentedAdaptations:controls.filter(c => c.adaptation).length,unexpectedMismatches:issues.length,geometryOrTypeDifferences:controls.filter(c => c.differences.length).length}
  mkdirSync(root,{recursive:true})
  writeFileSync(resolve(root,"fidelity.json"),JSON.stringify({version:1,browser:await browser.version(),counts,captures:profiles.captures,report,errors},null,2)+"\n")
  process.stdout.write(JSON.stringify(counts)+"\n")
  assert.deepEqual(errors,[])
  assert.deepEqual(issues,[])
  assert.equal(counts.documentedAdaptations,1)
  assert.equal(controls.filter(c => c.capture === "cf-public").length,12)
  assert.equal(controls.filter(c => c.capture === "wiki-solar").length,23)
  assert.equal(controls.filter(c => c.capture === "fb-public").length,8)
  assert.equal(controls.filter(c => c.capture === "ig-public").length,19)
  assert.equal(controls.filter(c => c.capture === "ln-public").length,15)
  assert.equal(controls.filter(c => c.capture === "calendar-widget").length,19)
  for (const [capture,count] of [["yt-search",11],["yt-watch",12],["yt-idle",2],["yt-public",5],["tt-public",11],["sp-search",9]])
    assert.equal(controls.filter(c => c.capture === capture).length,count)
  assert.equal(controls.filter(c => c.capture === "home-gmail").length,3)
  assert.equal(controls.filter(c => c.capture === "home-chase").length,2)
  assert.equal(controls.filter(c => c.capture === "home-craigslist").length,23)
  assert.ok(counts.fields >= 9 && counts.sitesWithChecks === 17 && counts.controls >= 222)
  assert.ok(counts.pointerTargets > 0 && counts.keyboardTargets >= 2)
  assert.ok(controls.filter(c => c.capture).length >= 202)
  assert.equal(controls.length,counts.fields + Object.values(profiles.controls).flat().length)
} finally {
  await browser?.close()
  await server.close()
}
