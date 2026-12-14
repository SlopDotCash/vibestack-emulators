// spec/index.md, "Story: Enter a simulation"
// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Exchange messages"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import puppeteer from "puppeteer-core"
import { startTwins } from "../src/server.ts"

const root = resolve(import.meta.dirname,"../dist/gallery")
const screens = [{name:"Desktop",width:1440,height:900},{name:"Mobile",width:390,height:844}]
const run = "?run=gallery"
const records = []
const problems = []
const escape = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")

async function capture(page,url,id,stage,title) {
  const record = {id,stage,title,frames:[]}
  for (const {name,width,height} of screens) {
    await page.setViewport({width,height,deviceScaleFactor:1})
    const response = await page.goto(url+run,{waitUntil:"load"})
    assert.equal(response.status(),200,id+" "+stage)
    const checks = await page.evaluate(async () => {
      await document.fonts.ready
      const empty = [...document.querySelectorAll("button,a[href],[role=button]")].filter(node =>
        node.getClientRects().length && !node.closest('[inert],[aria-hidden="true"]') && !node.innerText?.trim() &&
        !node.getAttribute("aria-label") && !node.getAttribute("aria-labelledby") && !node.getAttribute("title") &&
        !node.querySelector('img[alt]:not([alt=""]),svg title'))
      return {
        width:window.innerWidth,
        overflow:document.documentElement.scrollWidth-window.innerWidth,
        brokenImages:Array.from(document.images).filter(image => !image.complete || !image.naturalWidth).length,
        unnamed:empty.map(node=>[node.localName,node.className]),
        credentialFields:document.querySelectorAll('input[type="password"],input[autocomplete="one-time-code"],input[autocomplete^="cc-"]').length,
        simulation:document.querySelector(".bar strong")?.innerText,
        hasContent:Boolean(document.querySelector("main")?.innerText.trim())
      }
    })
    const file = id+"-"+stage+"-"+width+".png"
    if (checks.width !== width || checks.overflow > 1 || checks.brokenImages || checks.unnamed.length ||
      checks.credentialFields || checks.simulation !== "Local simulation" || !checks.hasContent)
      problems.push({file,checks})
    const image = await page.screenshot({type:"png",path:resolve(root,file)})
    record.frames.push({name,width,height,file,sha256:createHash("sha256").update(image).digest("hex"),checks})
  }
  records.push(record)
}

function render(sites,browser) {
  function block(row) {
    return `<div class="pair"><h3>${escape(row.title)}</h3>${row.frames.map(f => `<figure>
      <a href="${f.file}"><img width="${f.width}" height="${f.height}" alt="${escape(row.title)} · ${f.name}" loading="lazy" src="${f.file}"></a>
      <figcaption>${f.name} · ${f.width} × ${f.height}</figcaption></figure>`).join("")}</div>`
  }
  const sections = [{id:"directory",title:"Getting started",category:"Run setup"},...sites]
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'">
    <title>Website gallery · Vibestack local simulations</title>
    <style>
    *{box-sizing:border-box}html{scroll-padding-top:20px}body{margin:0;color:#172a3b;background:#f3f6f8;font:16px/1.55 system-ui,sans-serif}header{background:#132537;color:#fff;padding:32px max(4vw,20px)}
    h1,h2,h3,p{margin:0}h1{font-size:clamp(28px,4vw,44px);line-height:1.2;margin-bottom:12px;letter-spacing:-.025em}
    h2{font-size:29px;letter-spacing:-.02em}h3{grid-column:1/-1;font-size:16px;font-weight:600}
    strong,small{display:block;font-size:12px;font-weight:650;letter-spacing:.1em;text-transform:uppercase}
    strong{color:#aee0ca;margin-bottom:10px}small{color:#2a6958}
    header p{max-width:74ch;color:#e6edf5}header a{color:#afe3d8}p+p{margin-top:8px}
    a{color:#165e78;text-underline-offset:3px}a:focus-visible{outline:3px solid #eda733;outline-offset:3px}
    .wrap{display:grid;grid-template-columns:172px minmax(0,1fr);gap:3vw;max-width:1700px;margin:auto;padding:24px 4vw}
    nav{align-self:start;position:sticky;top:16px;max-height:calc(100vh - 32px);overflow:auto;padding:4px}
    nav a{display:block;padding:5px 8px;border-radius:6px;text-decoration:none;font-weight:550;font-size:14px}
    nav a:is(:hover,:focus-visible){background:#dbece7}section{margin:0 0 46px}section+section{border-top:1px solid #cad7df;padding-top:22px}
    .heading{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap}
    .pair{display:grid;grid-template-columns:minmax(0,144fr) minmax(155px,39fr);align-items:start;gap:15px;background:white;padding:18px;margin-top:16px;border:1px solid #dce4e9;border-radius:13px}
    figure{margin:0;min-width:0}figure a{display:block}img{display:block;width:100%;height:auto;border:1px solid #dce4e9}figcaption{font-size:13px;color:#456073;margin-top:7px}
    @media(max-width:950px){.wrap{display:block}nav{position:static;max-height:none;display:flex;flex-wrap:wrap;margin-bottom:30px}nav a{padding:5px 8px}}
    @media(max-width:640px){.pair{grid-template-columns:minmax(0,1fr);padding:12px}.pair figure+figure{max-width:260px;justify-self:center}}
    </style></head><body><header id="top"><strong>Vibestack · Local simulation</strong>
    <h1>Website gallery</h1><p>${sites.length} websites with synthetic data. Open a screen at its original size to inspect the layout. The mobile view uses a narrow Chrome viewport.</p>
    <p>${escape(browser)} · <a href="checks.json">Layout checks and image hashes</a></p>
    <p>These screens show local runs. They do not establish visual equivalence with live websites.</p></header>
    <div class="wrap"><nav aria-label="Gallery">${sections.map(s => `<a href="#${s.id}">${escape(s.title)}</a>`).join("")}</nav>
    <main>${sections.map(s => `<section id="${s.id}"><small>${escape(s.category)}</small><div class="heading"><h2>${escape(s.title)}</h2><a href="#top">Back to top</a></div>
      ${records.filter(r => r.id === s.id).map(block).join("")}</section>`).join("")}</main></div></body></html>`
}

mkdirSync(root,{recursive:true})
const server = await startTwins({port:0})
let browser
try {
  browser = await puppeteer.launch({...(process.env.CHROME ? {executablePath:process.env.CHROME} : {channel:"chrome"}),timeout:150000,protocolTimeout:150000})
  const page = await browser.newPage()
  page.setDefaultTimeout(90000)
  page.on("pageerror",error => problems.push(String(error)))
  page.on("response",res => { if (res.status() >= 400) problems.push({path:new URL(res.url()).pathname,status:res.status()}) })
  await page.setRequestInterception(true)
  page.on("request",req => {
    if (new URL(req.url()).origin === server.origin || req.url().startsWith("data:image/svg+xml")) return req.continue()
    problems.push("Unexpected network request")
    return req.abort()
  })
  const {sites} = await (await fetch(server.origin+"/api/catalog"+run)).json()
  assert.equal(sites.length,17)
  assert.equal(new Set(sites.map(site => site.id)).size,17)
  await capture(page,server.origin+"/","directory","home","Choose a simulation")
  for (const {id,path,apiPath,title} of sites) {
    assert.match(id,/^[a-z]+$/)
    assert.equal(path,"/sites/"+id+"/")
    assert.equal(apiPath,"/api/"+id)
    const action = async data => {
      const result = await fetch(server.origin+apiPath+"/actions"+run,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)})
      assert.equal(result.status,200,id+" "+data.action)
      return result.json()
    }
    const url = server.origin+path
    if (id === "wikipedia") await capture(page,url,"directory","signin","Practice sign-in")
    await action({action:"signIn"})
    if (id === "wikipedia") await capture(page,url,"directory","verify","Approve or deny a demo session")
    const state = await action({action:"verify",approved:true})
    await capture(page,url,id,"home",title+" · Home")
    const item = state.results[0]
    const opened = await action({action:id === "gmail" ? "readMessage" : "selectItem",item:item.id})
    assert.equal(opened.selected,item.id)
    await capture(page,url,id,"detail",title+" · "+item.title)
    await action({action:"reset"})
    process.stdout.write(id+" · desktop and mobile\n")
  }
  const version = await browser.version()
  const images = records.flatMap(record=>record.frames)
  assert.equal(images.length,74)
  assert.equal(new Set(images.map(image=>image.file)).size,images.length)
  writeFileSync(resolve(root,"checks.json"),JSON.stringify({version:1,browser:version,synthetic:true,records,problems},null,2)+"\n")
  writeFileSync(resolve(root,"index.html"),render(sites,version))
  assert.deepEqual(problems,[])
  process.stdout.write("Verified "+images.length+" simulation views in dist/gallery/index.html\n")
} finally {
  await browser?.close()
  await server.close()
}
