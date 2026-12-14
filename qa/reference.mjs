import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { resolve, join } from "node:path"
import { gzipSync } from "node:zlib"
import puppeteer from "puppeteer-core"
import { compareControls, examples, primary, selectorDigest, summarize } from "./observations.mjs"

const approved = {
  craigslist:"https://sfbay.craigslist.org", linkedin:"https://www.linkedin.com", x:"https://x.com",
  tiktok:"https://www.tiktok.com", instagram:"https://www.instagram.com", facebook:"https://www.facebook.com",
  chase:"https://www.chase.com", youtube:"https://www.youtube.com", spotify:"https://open.spotify.com",
  instacart:"https://www.instacart.com", uber:"https://www.uber.com/us/en/ride/", taskrabbit:"https://www.taskrabbit.com",
  wikipedia:"https://en.wikipedia.org/wiki/Main_Page", google:"https://www.google.com",cloudflare:"https://www.cloudflare.com",
  gmail:"https://workspace.google.com/products/gmail/",gcal:"https://workspace.google.com/products/calendar/"
}
const digest = bytes => createHash("sha256").update(bytes).digest("hex")
const json = (file,value) => writeFileSync(file,JSON.stringify(value,null,2) + "\n")
const screen = {width:1440,height:900,deviceScaleFactor:1}
process.umask(0o077)
const root = resolve(import.meta.dirname,"../.cache/public",new Date().toISOString().replace(/[:.]/g,"-"))
const extended = process.argv[2] === "--examples"
const requested = process.argv.slice(extended ? 3 : 2)
const pages = extended ? examples : primary
const allowed = extended ? new Map([
  ["yt-public","www.youtube.com"],["yt-search","www.youtube.com"],["yt-watch","www.youtube.com"],
  ["tt-public","www.tiktok.com"],["ig-public","www.instagram.com"],["fb-public","www.facebook.com"],
  ["ln-public","www.linkedin.com"],["calendar-widget","calendar.google.com"],["wiki-solar","en.wikipedia.org"],
  ["cf-public","developers.cloudflare.com"],["sp-search","open.spotify.com"]
]) : new Map()
const targets = requested.length ? [...new Set(requested)] : pages.map(s => s.id)
if (targets.some(id => extended ? !allowed.has(id) || !pages.some(p => p.id === id) : !Object.hasOwn(approved,id))) throw new Error("Choose IDs from the public website catalog.")
mkdirSync(root,{recursive:true})
process.stdout.write(root + "\n")

async function inspectDocument(page) {
  return page.evaluate(() => {
    const nodes = []
    const clean = value => value?.replace(/\s+/g," ").trim().slice(0,180) ?? ""
    const fields = ["id","class","name","type","role","placeholder","title","alt","autocomplete","aria-label","aria-expanded","aria-haspopup","aria-autocomplete","aria-selected","aria-controls","aria-current","aria-pressed","data-testid","data-test-id","data-qa","data-e2e","for","tabindex","maxlength"]
    const interactive = 'a,button,textarea,select,input:not([type="hidden"]),[contenteditable="true"],[role="combobox"],[role="button"],[role="link"],[role="searchbox"],[role="textbox"],[role="menuitem"],[role="tab"]'
    function visit(element,parent) {
      const tag = element.localName
      const item = {tag,parent}
      const index = nodes.push(item) - 1
      const sensitive = element.matches('input[type="password"],input[type="email"],input[type="tel"],input[autocomplete*="password"],input[autocomplete="one-time-code"]')
      if (!sensitive && !["script","noscript","meta","style","link","base"].includes(tag) && element.getAttribute("type") !== "hidden") {
        const attrs = {}
        for (const name of fields) {
          const v = element.getAttribute(name)
          if (v && v.length < 400 && !/https?:\/\/|@|[a-z0-9_-]{70,}/i.test(v)) attrs[name] = v
        }
        if (Object.keys(attrs).length) item.attrs = attrs
        const box = element.getBoundingClientRect()
        if (box.width && box.height && (element.matches(interactive) || element.matches("header,nav,main,form,search,h1,h2,img,svg,[role]"))) {
          const style = getComputedStyle(element)
          if (style.visibility !== "hidden" && style.display !== "none") {
            item.box = [box.x,box.y,box.width,box.height]
            item.css = [style.display,style.fontFamily,style.fontSize,style.fontWeight,style.lineHeight,style.color,style.backgroundColor,style.borderRadius]
            item.control = element.matches(interactive)
            if (item.control) {
              const by = (element.getAttribute("aria-labelledby") || "").split(" ").map(id => document.getElementById(id)?.textContent || "").join(" ").trim()
              const native = element.matches("input,textarea,select,button")
                ? Array.from(element.labels ?? []).map(el => el.textContent).join(" ") : ""
              const alt = element.querySelector("img[alt]")?.getAttribute("alt")
              item.label = clean(by || attrs["aria-label"] || native || element.innerText || alt || attrs.alt || attrs.title || attrs.placeholder)
              if (item.label.includes("@") || item.label.includes("://")) item.label = "[omitted]"
            }
          }
        }
      }
      for (const child of element.children) visit(child,index)
      if (element.shadowRoot) {
        const shadow = nodes.push({tag:"#open-shadow-root",parent:index}) - 1
        for (const child of element.shadowRoot.children) visit(child,shadow)
      }
    }
    visit(document.documentElement,-1)
    const snapshot = document.implementation.createHTMLDocument("").importNode(document.documentElement,true)
    for (const el of snapshot.querySelectorAll("script,style,link,base,meta,noscript,iframe,object,embed,template,canvas,svg foreignObject,input[type=hidden]")) el.remove()
    for (const el of snapshot.querySelectorAll('input[type=password],input[type=email],input[type=tel],input[autocomplete*=password],input[autocomplete=one-time-code]')) (el.closest("form") ?? el).remove()
    const seen = [snapshot,...snapshot.querySelectorAll("*")]
    for (const el of seen) {
      for (const a of Array.from(el.attributes)) {
        if (!fields.includes(a.name) || a.value.length > 400 || /https?:\/\/|@|[a-z0-9_-]{70,}/i.test(a.value)) el.removeAttribute(a.name)
      }
      for (const child of [...el.childNodes]) {
        if (child.nodeType === 8) child.remove()
        else if (child.nodeType === 3 && (el.localName === "textarea" || /@|https?:\/\/|[a-z0-9_-]{70,}/i.test(child.textContent))) child.textContent = ""
      }
    }
    const publicHTML = snapshot.outerHTML
    return { publicHTML, nodes, viewport:[innerWidth,innerHeight], activeScripts:document.scripts.length }
  })
}

const browser = await puppeteer.launch({...(process.env.CHROME ? {executablePath:process.env.CHROME} : {channel:"chrome"}),timeout:150000,protocolTimeout:120000})
try {
  for (const id of targets) {
    const original = pages.find(r => r.id === id)
    const target = extended ? original.url : approved[id]
    const url = new URL(target)
    if (original.url !== target || url.protocol !== "https:" || url.port || url.username || url.password ||
        (extended && url.hostname !== allowed.get(id))) throw new Error("Public origin mismatch for " + id)
    const folder = join(root,id)
    mkdirSync(folder)
    const context = await browser.createBrowserContext()
    const info = {id,url:target,at:new Date().toISOString(),browser:await browser.version(),screen,status:"unknown"}
    try {
      const page = await context.newPage()
      await page.setViewport(screen)
      await page.setBypassServiceWorker(true)
      page.setDefaultTimeout(60000)
      await page.setRequestInterception(true)
      page.on("request",req => {
        if (req.isInterceptResolutionHandled()) return
        const url = new URL(req.url())
        if (!["GET","HEAD","OPTIONS"].includes(req.method()) || !["https:","data:","blob:"].includes(url.protocol)) return req.abort()
        if (extended && (req.resourceType() === "media" || req.isNavigationRequest() && url.origin !== new URL(target).origin))
          return req.abort()
        if (req.isNavigationRequest() && req.frame() === page.mainFrame() &&
          !(url.origin === new URL(target).origin || (id === "craigslist" && url.hostname === "www.craigslist.org"))) return req.abort()
        return req.continue()
      })
      const resources = []
      const pending = []
      page.on("response",res => {
        const type = res.request().resourceType()
        if (!["script","stylesheet","document"].includes(type) || res.status() !== 200) return
        if (type === "document" && res.request().frame() !== page.mainFrame()) return
        pending.push(res.content().then(bytes => {
          resources.push({type,bytes:bytes.length,sha256:digest(bytes)})
        }).catch(() => { resources.push({type,unavailable:true}) }))
      })
      const response = await page.goto(target,{timeout:90000,waitUntil:"domcontentloaded"})
      info.httpStatus = response?.status()
      if (!response?.ok()) { info.status = "blocked"; continue }
      await page.waitForNetworkIdle({idleTime:600,timeout:8000}).catch(()=>{})
      if (id === "yt-watch") await page.waitForSelector("#movie_player video",{visible:true,timeout:12000}).catch(() => {})
      if (original.selectors.length) {
        info.selectorDigest = selectorDigest(original.selectors)
        info.comparison = await page.evaluate(compareControls,original.selectors)
      }
      const {publicHTML,...frame} = await inspectDocument(page)
      if (/<script[ >]|<input[^>]+type="(?:hidden|password|email)"| (?:value|href|src|srcset|on[a-z]+|action)="/i.test(publicHTML))
        throw new Error("Unexpected interactive content in public HTML.")
      if (!page.url().startsWith("https:")) { info.status = "blocked"; continue }
      writeFileSync(join(folder,"rendered.html.txt"),publicHTML,{mode:0o600})
      info.sanitizedMarkup = digest(publicHTML)
      info.finalOrigin = new URL(page.url()).origin
      const screenshot = await page.screenshot({type:"png",captureBeyondViewport:false})
      await Promise.allSettled(pending)
      const content = JSON.stringify(frame)
      writeFileSync(join(folder,"screen.png"),screenshot)
      writeFileSync(join(folder,"elements.json.gz"),gzipSync(content))
      json(join(folder,"resources.json"),resources)
      info.document = resources.find(r => r.type === "document")?.sha256 ?? null
      info.outline = digest(content)
      info.screenshot = digest(screenshot)
      info.elements = frame.nodes.length
      info.controls = frame.nodes.filter(n => n.control).length
      info.status = info.controls ? "public" : "incomplete"
    } catch (error) {
      info.status = "unavailable"
      info.failure = error.name
      process.stderr.write(id + " " + error.message.slice(0,100) + "\n")
    } finally {
      json(join(folder,"observation.json"),info)
      process.stdout.write([id,info.status,info.httpStatus,info.elements,info.controls].join(" ") + "\n")
      await context.close()
    }
  }
} finally { await browser.close() }
summarize(root)
process.stdout.write("Local public reference report " + join(root,"index.html") + "\n")
