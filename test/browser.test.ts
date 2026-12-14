// spec/index.md, "Story: Enter a simulation"
// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Exchange messages"
// spec/index.md, "Story: Participate on a site"
// spec/index.md, "Story: Review and confirm"
import { afterAll, beforeAll, expect, test } from "vitest"
import { readFileSync } from "node:fs"
import puppeteer, { type Browser, type Page } from "puppeteer-core"
import { startTwins } from "../src/server.ts"

type Observation = { id: string, observed: string[], searchControl?: string }
const observations: { sites: Observation[] } = JSON.parse(readFileSync(new URL("../research/public-surfaces.json", import.meta.url), "utf8"))

let browser: Browser
let server: Awaited<ReturnType<typeof startTwins>>
type State = {
  site: string, run: string, phase: string, query: string, history: { kind: string, target: string, text: string, detail: string }[],
  selected: string, results: { id: string, author: string, title: string, body: string }[], cart: string[], totalCents?: number,
  messages: { id: string, title: string }[], actions: string[], view: string, pending: string,
  receipts: { title: string, description: string, total: number }[]
}
const scenarios = [
  ["craigslist","bicycle"], ["linkedin","designer"], ["x","sky"], ["tiktok","sky"],
  ["instagram","sunrise"], ["facebook","picnic"], ["chase","electric"], ["youtube","solar"],
  ["spotify","moonlit"], ["instacart","apples"], ["uber","penn"], ["taskrabbit","assembly"],
  ["wikipedia","solar"], ["google","visitor"], ["cloudflare","lantern"], ["gmail","observatory"],
  ["gcal","planning"]
]

beforeAll(async () => {
  server = await startTwins({ port: 0 })
  browser = await puppeteer.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" })
}, 120000)
afterAll(async () => {
  await browser?.close()
  await server?.close()
}, 60000)

async function instrument(page: Page, origin: string) {
  const problems: string[] = []
  page.on("pageerror", error => problems.push(String(error)))
  page.on("requestfailed", req => problems.push(req.url() + " " + req.failure()?.errorText))
  await page.setRequestInterception(true)
  page.on("request", req => {
    if (new URL(req.url()).origin === origin || (req.resourceType() === "image" && req.url().startsWith("data:image/svg+xml"))) return req.continue()
    problems.push(req.url())
    return req.abort()
  })
  return problems
}

test.each(scenarios)("exercise every advertised control on %s", async (id, term) => {
  const context = await browser.createBrowserContext()
  try {
    const page = await context.newPage()
    const problems = await instrument(page,server.origin)
    const run = "browser-" + id
    const root = server.origin + "/sites/" + id + "/?run=" + run
    const state = async (): Promise<State> => {
      const response = await fetch(server.origin + "/api/" + id + "/state?run=" + run)
      expect(response.status).toBe(200)
      return response.json() as Promise<State>
    }
    const verifyTask = async (completed: boolean, readOnly = false) => {
      const response = await fetch(server.origin + "/api/tasks?run=" + run)
      expect(response.status).toBe(200)
      const results = await response.json() as { run: string, tasks: { id: string, completed: boolean, instruction: string }[] }
      expect(results.run).toBe(run)
      expect(results.tasks).toHaveLength(17)
      const task = results.tasks.find(t => t.id === id)
      expect(task).toMatchObject({ completed, startPath:new URL(root).pathname + "?run=" + run })
      expect(await page.$eval(".mission p",el => el.textContent)).toContain(task!.instruction)
      expect(await page.$eval(".mission summary",el => el.textContent)).toBe(completed ? readOnly ? "✓ Research complete" : "✓ Task completed" : "Practice task")
    }
    const fromProvider = async (path: string) => {
      const response = await fetch(server.origin + path,{ headers:{ "x-vibestack-namespace":run } })
      expect(response.status).toBe(200)
      return response.json()
    }
    const body = () => page.$eval("main", el => el.innerText)
    const covered = new Set<string>()
    const fill = async (name: string, value: string) => {
      await page.locator(`[name="${name}"]:not([type=hidden])`).fill(value)
    }
    const step = async (name: string, action: string, status = 200) => {
      const story = ["signIn","verify","reset","signOut"].includes(action) ? "Enter a simulation"
        : ["search","profile","selectItem"].includes(action) ? "Find and select"
        : ["readMessage","reply","writeMessage","messages","compose"].includes(action) ? "Exchange messages"
        : ["addToCart","removeFromCart","checkout","review"].includes(action) ? "Review and confirm" : "Participate on a site"
      const quint = story === "Participate on a site" ? "participate" : action
      const listing = id === "craigslist" && action === "selectItem"
      const message = id === "instagram" && name === "Message" || id === "gmail" && ["Compose","Send (Ctrl-Enter)"].includes(name)
      const clip = id === "tiktok" && name === "Watch in full screen"
      const option = id === "taskrabbit" && name === "Furniture Assembly"
      const selector = `::-p-aria([role="${listing || option ? "link" : "button"}"][name="${name}"])`
      const scope = id === "cloudflare" && name === "Search" ? "form[role=search] " : ""
      const button = await page.$(scope + selector)
      if (!button) throw new Error(`${id} expected ${name} on ${await body()}`)
      expect(await button.evaluate(el => [el.tagName,el.getAttribute("data-story"),el.getAttribute("data-quint"),el.getAttribute("data-action")]))
        .toEqual([listing || option ? "A" : message || clip ? "DIV" : id === "google" && (name === "Google Search" || name === "I'm Feeling Lucky") ? "INPUT" : "BUTTON",`spec/index.md, "Story: ${story}"`,quint,action])
      const [navigation] = await Promise.all([page.waitForNavigation({waitUntil:"load"}), message ? button.press("Enter") : button.click()])
      expect(navigation?.status(), `${name} on ${id}`).toBe(status)
      expect(page.url()).toBe(root)
      if (status === 200) covered.add(action)
      const current = await state()
      expect(current.site).toBe(id)
      expect(current.run).toBe(run)
      return current
    }
    const home = () => step(id === "gmail" ? "Inbox" : "Home","search")
    const open = async (row: State["results"][number]) => {
      const next = await step(row.title, id === "gmail" ? "readMessage" : "selectItem")
      expect(next.selected).toBe(row.id)
      expect(await body()).toContain(row.title)
    }
    await page.goto(server.origin + "/?run=" + run)
    if (id !== "tiktok") {
      const asset = await page.$eval(`a.tile.${id} img`,el => [(el as HTMLImageElement).naturalWidth,(el as HTMLImageElement).naturalHeight])
      for (const size of asset) expect(size).toBeGreaterThan(0)
    }
    const link = await page.$(`a[href="/sites/${id}/?run=${run}"]`)
    expect(link).toBeTruthy()
    await Promise.all([page.waitForNavigation({waitUntil:"load"}),link!.click()])
    expect(page.url()).toBe(root)
    await verifyTask(false)
    expect(await page.$("input[type=password]")).toBeNull()
    expect(await page.$(".login img")).toBeNull()
    expect((await step("Sign in","signIn")).phase).toBe("challenge")
    await page.click('input[value="false"]')
    expect((await step("Verify","verify",409)).phase).toBe("challenge")
    expect(await body()).toContain("declined")
    await page.click('input[value="true"]')
    const active = await step("Verify","verify")
    expect(active.phase).toBe("active")
    if (id === "wikipedia") {
      expect(await page.$('form#search-form[role="search"] input#searchInput[name="search"]')).toBeTruthy()
      const width = await page.$eval('img[src*="Wikipedia-logo"]',img => (img as HTMLImageElement).naturalWidth)
      expect(width).toBeGreaterThan(0)
    }
    const queryName = id === "wikipedia" || id === "taskrabbit" ? "search" : id === "youtube" ? "search_query" : "q"
    const queryLabel = id === "wikipedia" ? "Search Wikipedia" : id === "uber" ? "Dropoff location needs to be filled in"
      : id === "spotify" ? "What do you want to play?" : id === "x" ? "Search query" : "Search"
    const nativeSearch = await page.$('form[role="search"] [name="' + queryName + '"]')
    expect(await nativeSearch?.evaluate(el => el.getAttribute("aria-label"))).toBe(queryLabel)
    const observed = observations.sites.find(site => site.id === id)
    expect(observed).toBeDefined()
    if (observed?.searchControl) {
      expect(observed.observed).toContain(observed.searchControl)
      expect(await page.$('form[role="search"] ' + observed.searchControl + '[name="' + queryName + '"]')).toBeTruthy()
    }
    if (id === "craigslist") {
      const count = await page.$$(".cl-content ol.cl-static-search-results > li.cl-static-search-result > a > .title + .details > .price + .location")
      expect(count).toHaveLength(active.results.length)
      await page.click(".cl-goto-favorites")
      expect(await page.$eval("#cl-saved:target",el => el.textContent)).toContain("No favorites yet")
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("cl-saved")
      await page.click(".cl-goto-post")
      expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("detail")
      const group = ".cl-groups .category-sse + .link-container"
      const bikes = await page.$(group+' ::-p-aria([role="link"][name="bikes"])')
      expect(await bikes!.evaluate(el => [el.tagName,el.className,el.getAttribute("data-story"),el.getAttribute("data-quint")]))
        .toEqual(["A","cl-app-anchor text-only",'spec/index.md, "Story: Find and select"',"search"])
      expect(await page.$$(".categories .cl-link-table > .link-container > .column > a.cl-app-anchor")).toHaveLength(184)
      expect(await page.$$(".cl-date-picker tr.week > td")).toHaveLength(35)
      expect(await page.$$("#nearby a")).toHaveLength(18)
      await page.click('button[aria-controls="nearby"]')
      expect(await page.$("#nearby[hidden]")).toBeTruthy()
      await page.click('button[aria-controls="nearby"]')
      expect(await page.$("#nearby[hidden]")).toBeNull()
      await Promise.all([page.waitForNavigation({waitUntil:"load"}),bikes!.press("Enter")])
      expect((await state()).results.map(row => row.id)).toEqual(["bike"])
      await home()
      const scoped = async (name:string, role:string, term:string, expected:string[]) => {
        const target = await page.$(`::-p-aria([role="${role}"][name="${name}"])`)
        if (!target) throw new Error("No accessible " + role + " for " + name)
        expect(await target.evaluate(node => [node.getAttribute("data-story"),node.getAttribute("data-quint")]))
          .toEqual(['spec/index.md, "Story: Find and select"',"search"])
        const [navigation] = await Promise.all([page.waitForNavigation({waitUntil:"load"}),target.click()])
        expect(navigation?.status()).toBe(200)
        const after = await state()
        expect(after.query).toBe(term)
        expect(after.results.map(row => row.id)).toEqual(expected)
        await home()
      }
      await scoped("Events on Dec 18","link","Dec 18",["picnic"])
      await scoped("sby","button","sby",["coffee","sedan"])
      await scoped("bakersfield","link","bakersfield",["bread"])
      await scoped("chico","link","chico",[])
    }
    if (id === "spotify") expect(await page.$('form[role=search] > .v7y8KylpRn9udNgOgj0r > input[data-testid=search-input]')).toBeTruthy()
    if (id === "x") {
      expect(await page.$('[data-testid=SearchBox_Search_Input_label] > div > div > input[data-testid=SearchBox_Search_Input]')).toBeTruthy()
      await page.focus('[role=tab][aria-selected=true]')
      await page.keyboard.press("ArrowRight")
      expect(await page.$eval('[role=tab][aria-selected=true]',el => el.textContent)).toBe("Following")
      expect(await page.$eval('[role=tabpanel]',el => (el as HTMLElement).innerText)).toContain("Follow someone")
      await page.keyboard.press("Home")
      expect(await page.$eval('[role=tabpanel]',el => (el as HTMLElement).innerText)).toContain("Lantern is live")
      expect((await state()).history).toEqual(active.history)
    }
    if (id === "instagram") expect(await page.$$("article.ig-post .ig-media-frame img.art")).toHaveLength(active.results.length)
    if (id === "facebook") expect(await page.$$("article.fb-card .fb-action-bar")).toHaveLength(active.results.length)
    if (id === "gmail") {
      expect(await page.$('div[gh=cm][role=button]#compose-btn[data-quint=compose]')).toBeTruthy()
      expect(await page.$('#searchBar > input#searchInput[placeholder="Search mail"]')).toBeTruthy()
      expect(await page.$$('table[role=grid] tr[role=row].zA.zE')).toHaveLength(active.results.length)
    }
    if (id === "gcal") {
      expect(await page.$eval("c-wiz main#YPCqFe .RAaXne[role=grid]",el => el.getAttribute("aria-label"))).toBe("December 2026")
      await page.click('button[aria-controls="calendar-views"]')
      await page.click('li[data-display="schedule"]')
      expect(await page.$("#results:not([hidden])")).toBeTruthy()
      const slot = await page.$eval('table[role=grid] td[role=gridcell]:has([data-eventid=planning])',day => day.getAttribute("aria-label"))
      expect(slot).toBe("2026-12-14")
    }
    if (id === "uber") {
      const pickup = "#rv-pudo-select-pickup"
      await page.locator(pickup).fill("Unknown pickup")
      await page.click('a[data-testid=button][aria-label="See prices"]')
      expect(await page.$(".pickup-error:not([hidden])")).toBeTruthy()
      expect((await state()).query).toBe("")
      await page.locator(pickup).fill("harbor")
      await page.keyboard.press("ArrowDown")
      await page.keyboard.press("Enter")
      expect(await page.$eval("input#rv-pudo-select-pickup",el => el.value)).toBe("Harbor Market")
      await fill(queryName,"penn")
      await page.keyboard.press("Escape")
      const prices = await page.$('::-p-aria([role="link"][name="See prices"])')
      expect(await prices!.evaluate(el => [el.getAttribute("data-story"),el.getAttribute("data-quint")]))
        .toEqual(['spec/index.md, "Story: Find and select"',"search"])
      await Promise.all([page.waitForNavigation({waitUntil:"load"}),prices!.click()])
      expect((await state()).query).toBe("penn")
      await step("Penn Station","selectItem")
      expect(await page.$eval('select[name=pickup]',el => (el as HTMLSelectElement).value)).toBe("Harbor Market")
      await step("Review ride","review")
      expect(await body()).toContain("Harbor Market → Penn Station")
      await step("Cancel","search")
      expect((await state()).pending).toBe("")
      await page.click("[data-home]")
      expect(await page.$eval("input#rv-pudo-select-pickup",el => el.value)).toBe("Home")
      await home()
    }
    if (id === "instacart") {
      const bakery = await step("Bakery","search")
      expect(bakery.results.map(row => row.id)).toEqual(["bread"])
      await home()
    }
    if (id === "cloudflare") {
      const original = await state()
      const trigger = 'cfdocs-search#search > button.search-button[type=button][aria-label=Search]'
      const dialog = 'dialog#docs-search[open]'
      const field = dialog + ' input[aria-label="Search documentation"]'
      expect(await page.$eval(trigger,el => el.closest("form"))).toBeNull()
      await page.click(trigger)
      expect(await page.$eval(field,el => document.activeElement === el)).toBe(true)
      await page.locator(field).fill("missing <tag>")
      await page.keyboard.press("Enter")
      expect(await page.$eval(dialog + " [role=status]",el => el.textContent)).toBe("No matching documentation")
      expect(await page.$$(dialog + " li:not([hidden])")).toHaveLength(0)
      expect(page.url()).toBe(root)
      await page.keyboard.press("Escape")
      expect(await page.$(dialog)).toBeNull()
      expect(await page.$eval(trigger,el => document.activeElement === el)).toBe(true)
      await page.keyboard.down("Control")
      await page.keyboard.press("k")
      await page.keyboard.up("Control")
      await page.locator(field).fill("IPv4 host")
      expect(await page.$$eval(dialog + " li:not([hidden]) a",nodes => nodes.map(el => el.textContent))).toEqual(["Reference"])
      await page.keyboard.press("ArrowDown")
      expect(await page.evaluate(() => document.activeElement?.getAttribute("href"))).toBe("#reference")
      await page.keyboard.press("Enter")
      await page.waitForSelector("#reference:target")
      expect(await page.$(dialog)).toBeNull()
      expect(await state()).toEqual(original)
      await page.goto(root)
      await page.click('button[aria-label="Search Cloudflare"]')
      expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("q")
    }
    const previews = await page.$$eval("img.art",imgs => imgs.map(img => [img.naturalWidth,img.naturalHeight,img.alt]))
    if (["instagram","facebook","tiktok","youtube","spotify","instacart","craigslist"].includes(id)) {
      expect(previews).toHaveLength(active.results.length)
      for (const preview of previews) expect(preview).toEqual([480,300,expect.stringMatching(/ preview$/)])
    }
    await page.setViewport({width:390,height:844})
    const screen = await page.evaluate(() => ({
      overflow:document.documentElement.scrollWidth > innerWidth,
      unlabeled:[...document.querySelectorAll("button")].filter(el => !el.textContent.trim()).length,
      forms:[...document.forms].every(form => form.action === location.href && form.method === "post")
    }))
    expect(screen).toEqual({overflow:false,unlabeled:0,forms:true})
    await page.setViewport({width:1280,height:850})
    const supports = (a: string) => active.actions.includes(a)
    const search = async (q: string) => {
      await fill(queryName,q)
      const response = await step("Search","search")
      expect(response.query).toBe(q)
      expect(await body()).toContain(q)
      return response
    }
    if (["x","google","youtube","spotify","instacart","taskrabbit","uber"].includes(id)) {
      const chooser = `form[role=search] [name="${queryName}"]`
      const list = await page.$eval(chooser,input => input.getAttribute("aria-controls"))
      expect(list).toBeTruthy()
      const popup = "#" + list
      const expanded = () => page.$eval(chooser,input => input.getAttribute("aria-expanded"))
      const typed = () => page.$eval(chooser,input => (input as HTMLInputElement).value)
      if (id === "taskrabbit") {
        const trigger = 'form[role=search] button.TRButton-Root[data-testid="searchButton"]'
        const control = await page.$(trigger)
        expect(await page.$$(trigger)).toHaveLength(1)
        expect(await control!.evaluate(el => [el.getAttribute("type"),el.getAttribute("data-story"),el.getAttribute("data-quint")]))
          .toEqual(["button",'spec/index.md, "Story: Find and select"',"search"])
        expect(await expanded()).toBe("false")
        await control!.click()
        expect(await page.$eval(chooser,el => document.activeElement === el)).toBe(true)
        expect(await expanded()).toBe("true")
        expect(await page.$eval(popup,el => el.getAttribute("role"))).toBe("listbox")
        const displayed = () => page.$$eval(popup + ' [role=option]:not([hidden])',nodes => nodes.map(el => el.textContent))
        expect(await displayed()).toEqual(active.results.map(row => row.title))
        await page.keyboard.press("ArrowDown")
        await page.keyboard.press("Enter")
        expect(await typed()).toBe(active.results[0].title)
        expect(await control!.evaluate(el => el.getAttribute("type"))).toBe("submit")
        await page.keyboard.press("End")
        await page.keyboard.down("Shift")
        await page.keyboard.press("Home")
        await page.keyboard.up("Shift")
        await page.keyboard.press("Backspace")
        expect(await typed()).toBe("")
        expect(await control!.evaluate(el => el.getAttribute("type"))).toBe("button")
        expect(await expanded()).toBe("false")
        await page.keyboard.press("Enter")
        expect(await expanded()).toBe("true")
        await page.keyboard.press("Escape")
        expect(await expanded()).toBe("false")
        expect(await state()).toEqual(active)
        await fill(queryName,term)
        expect(await displayed()).toEqual(["Furniture assembly"])
        expect(await control!.evaluate(el => el.getAttribute("type"))).toBe("submit")
      }
      await fill(queryName,term)
      expect(await expanded()).toBe("true")
      await page.keyboard.press("ArrowUp")
      const activeOption = await page.$eval(chooser,input => input.getAttribute("aria-activedescendant"))
      expect(activeOption).toBeTruthy()
      expect(await page.$(popup + ' [aria-selected="true"]#' + activeOption)).toBeTruthy()
      await page.keyboard.press("Escape")
      expect(await expanded()).toBe("false")
      expect(await typed()).toBe(term)
      await page.keyboard.press("ArrowDown")
      const first = await page.$eval(popup + ' [aria-selected="true"]',row => row.textContent!)
      await page.keyboard.press("Enter")
      expect(await expanded()).toBe("false")
      expect(await typed()).toBe(first)
      expect((await state()).query).toBe("")
      await fill(queryName,term)
      await page.click(popup + ' [role=option]:not([hidden])')
      expect(await typed()).toBe(first)
      expect((await state()).query).toBe("")
      const selected = await step("Search","search")
      expect(selected.query).toBe(first)
      expect(selected.results.some(r => r.title === first)).toBe(true)
      await home()
      await fill(queryName,"nomatch7352")
      expect(await expanded()).toBe("false")
    }
    if (id === "google") {
      for (const [id,label,example] of [["lens","Search by image","Solar System"],["voice","Search by voice","Lantern Observatory"]]) {
        const trigger = await page.$(`::-p-aria([role="button"][name="${label}"])`)
        expect(trigger).toBeTruthy()
        await trigger!.press("Enter")
        expect(await page.$("dialog#" + id + "[open]")).toBeTruthy()
        await page.click("dialog[open] [data-example]")
        expect(await page.$eval("textarea.gLFyf",el => (el as HTMLTextAreaElement).value)).toBe(example)
        expect(await page.$("dialog[open]")).toBeNull()
      }
      await fill("q","solar")
      expect((await step("I'm Feeling Lucky","selectItem")).selected).toBe("solar")
      expect(await body()).toContain("Solar System")
      await home()
      await fill("q","lantern")
      expect((await step("Google Search","search")).query).toBe("lantern")
    }
    if (id === "taskrabbit") {
      expect(await page.$('form[role=search] button[data-testid=searchButton][type=submit]:not([data-submit])')).toBeTruthy()
      const services = ["Hanging Lights","Holiday Decorating","Tree Setup","Gift Wrapping","Running Errands","Furniture Assembly","Storage","Snow Removal"]
      expect(await page.$$eval("ul.tr-hero-b__pills a",links => links.map(el => el.textContent))).toEqual(services)
      for (const title of services.filter(s => s !== "Furniture Assembly")) {
        const anchor = await page.$(`::-p-aria([role="link"][name="${title}"])`)
        expect(await anchor!.evaluate(el => [el.getAttribute("data-story"),el.getAttribute("data-quint")]))
          .toEqual(['spec/index.md, "Story: Find and select"',"search"])
        await Promise.all([page.waitForNavigation({waitUntil:"load"}),anchor!.click()])
        expect((await state()).results.map(r => r.title)).toEqual([title])
        await home()
      }
      expect((await step("Furniture Assembly","search")).results.map(r => r.id)).toEqual(["desk"])
    }
    if (id === "youtube" || id === "tiktok") {
      const beforeFilter = await state()
      const picker = id === "youtube" ? "[data-filter=like]" : "[data-filter=follow]"
      await page.click(picker)
      expect(await page.$eval("[data-filter-empty]",el => el.hasAttribute("hidden"))).toBe(false)
      expect(await page.$$("[data-follow]:not([hidden])")).toHaveLength(0)
      await page.click("[data-filter=all]")
      expect(await page.$$("[data-follow]:not([hidden])")).toHaveLength(6)
      expect(await state()).toEqual(beforeFilter)
    }
    if (id === "youtube") {
      await page.click("[data-video-guide]")
      expect(await page.$eval("[data-video-guide]",el => el.getAttribute("aria-expanded"))).toBe("true")
      await page.click("[data-video-guide]")
      for (const [selector,selected] of [["#film-aurora","aurora"],["#film-lunar","lunar"],["#film-meteor","meteor"]]) {
        const link = await page.$('a#video-title[href="' + selector + '"]')
        expect(await link?.evaluate(el => [el.getAttribute("data-story"),el.getAttribute("data-quint"),el.getAttribute("title")]))
          .toEqual(['spec/index.md, "Story: Find and select"',"selectItem",active.results.find(r => r.id === selected)?.title])
        await Promise.all([page.waitForNavigation({waitUntil:"load"}),link!.click()])
        expect((await state()).selected).toBe(selected)
        expect(await page.$eval("ytd-watch-metadata #title h1",el => el.innerText)).toBe(active.results.find(r => r.id === selected)?.title)
        await home()
      }
    }
    if (id === "tiktok") {
      await page.click('button[role=searchbox][data-e2e=nav-search]')
      expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("q")
      expect((await step("Education","search")).results.map(r => r.id)).toEqual(["sky"])
      expect((await step("Watch in full screen","selectItem")).selected).toBe("sky")
      await home()
      expect((await step("Daily Life","search")).results.map(r => r.id)).toEqual(["eclipse"])
      expect((await step("Nature","search")).results.map(r => r.id)).toEqual(["aurora","meteor"])
      expect((await step("Science","search")).results.map(r => r.id)).toEqual(["lunar"])
      expect((await step("All","search")).query).toBe("")
    }
    expect((await search("unmatched123xyz")).results).toHaveLength(0)
    const found = await search(term)
    expect(found.results.length).toBeGreaterThan(0)
    await page.reload({waitUntil:"load"})
    expect(await body()).toContain(term)
    const row = found.results[0]
    await open(row)
    if (id === "instagram") expect(await page.$('.ig-comments-list .ig-comment-textarea[data-comment-input="' + row.id + '"]')).toBeTruthy()
    if (id === "facebook") expect(await page.$('.fb-comment-input-box textarea[data-comment-input="' + row.id + '"]')).toBeTruthy()
    if (id === "gmail") {
      await step("Star","star")
      await step("Unstar","unstar")
      expect((await step("Archive","archive")).history.at(-1)?.target).toBe(row.id)
      await step("View message details","selectItem")
    }
    if (supports("profile")) {
      expect((await step(row.author,"profile")).view).toBe("profile")
      if (["instagram","linkedin","facebook"].includes(id)) {
        const original = await state()
        const menu = id === "instagram" ? "Options" : id === "linkedin" ? "Open menu" : "Profile settings see more options"
        const trigger = await page.$(`::-p-aria([role="button"][name="${menu}"])`)
        if (!trigger) throw new Error("Missing profile menu " + menu)
        await trigger.press("Enter")
        expect(await trigger.evaluate(el => el.getAttribute("aria-expanded"))).toBe("true")
        expect(await page.$eval("#profile-options",el => el.hasAttribute("hidden"))).toBe(false)
        await page.keyboard.press("Escape")
        expect(await trigger.evaluate(el => el.getAttribute("aria-expanded"))).toBe("false")
        await page.focus("#tab-0")
        await page.keyboard.press("ArrowRight")
        expect(await page.$eval("#panel-1",el => el.hasAttribute("hidden"))).toBe(false)
        expect(await page.$eval("#panel-0",el => el.hasAttribute("hidden"))).toBe(true)
        if (id === "linkedin") {
          expect(await body()).toContain("Hiring a product designer")
          await page.click("#tab-0")
          await page.click("a.top-card-layout__cta")
          expect(await page.$eval("nav[data-test-id=nav-tabs] [aria-current=true]",el => el.textContent)).toBe("Jobs")
        }
        if (id === "instagram") {
          expect(await body()).toContain("No reels yet.")
          await page.click('button[aria-label="Next"]')
          expect(await page.$eval(".ig-highlights ul",el => el.scrollLeft)).toBeGreaterThan(0)
          await page.waitForSelector('button[aria-label="Previous"]',{visible:true})
          await page.click('button[aria-label="Previous"]')
          expect(await page.$eval(".ig-highlights ul",el => el.scrollLeft)).toBe(0)
        }
        if (id === "facebook") {
          expect(await body()).toContain("About " + row.author)
          await page.keyboard.press("End")
          expect(await page.$eval('[role=tab][aria-selected=true]',el => el.textContent)).toBe("Photos")
        }
        if (id !== "linkedin") {
          const photo = id === "instagram" ? '.ig-highlights a[aria-label="View Recent highlight"]' : "#panel-2 .fb-album a"
          await page.click(photo)
          expect(await page.$eval("dialog[open] img",el => el.getAttribute("src"))).toBe(await page.$eval(photo + " img",el => el.getAttribute("src")))
          await page.keyboard.press("Escape")
          expect(await page.$("dialog[open]")).toBeNull()
        }
        await page.click("#tab-0")
        expect(await page.$eval("#panel-0",el => el.hasAttribute("hidden"))).toBe(false)
        expect(await state()).toEqual(original)
      }
      if (id === "x" || id === "instagram" || id === "tiktok") {
        if (id === "x") expect(await page.$('button[role=button][data-testid=sendDMFromProfile]')).toBeTruthy()
        expect((await step("Message","compose")).view).toBe("compose")
        expect(await page.$eval('[name=item]',el => (el as HTMLSelectElement).value)).toBe(row.author)
        await home()
        await open(row)
        await step(row.author,"profile")
      }
      if (id === "youtube" || id === "tiktok") {
        await page.focus('[role=tab][data-filter=all]')
        await page.keyboard.press("ArrowRight")
        expect(await page.$eval('[role=tab][aria-selected=true]',el => el.textContent)).toBe("Liked")
        expect(await page.$eval("[data-filter-empty]",el => el.hasAttribute("hidden"))).toBe(false)
        await page.keyboard.press("ArrowLeft")
        expect(await page.$eval('[role=tab][aria-selected=true]',el => el.textContent)).toBe("Videos")
      }
      if (supports("follow")) {
        if (id === "tiktok") expect(await page.$eval("[data-e2e=follow-button]",el => el.textContent)).toBe("Follow")
        expect((await step(id === "youtube" ? "Subscribe" : id === "tiktok" ? "Follow " + row.author : "Follow","follow")).history.at(-1)?.target).toBe(row.author)
        if (id === "x") {
          await home()
          await page.click('[role=tab][aria-selected=false]')
          const shown = await page.$$eval('[role=tabpanel] article',rows => rows.filter(el => el.offsetWidth > 0).map(el => el.dataset.postId))
          expect(shown).toEqual([row.id])
          await step(row.author,"profile")
        }
        await step(id === "youtube" ? "Unsubscribe" : id === "tiktok" ? "Unfollow " + row.author : "Unfollow","unfollow")
      }
      if (supports("friend")) {
        await step(id === "linkedin" ? "Connect" : "Add friend","friend")
        expect(await body()).toContain("Request sent")
      }
      await home()
      if (id !== "gmail") await open(row)
    }
    if (supports("like")) {
      await step("Like","like")
      await step("Unlike","unlike")
    }
    if (supports("save")) {
      expect((await step(id === "x" ? "Bookmark" : "Save","save")).history.at(-1)?.target).toBe(row.id)
      if (id === "craigslist") {
        await home()
        await page.click(".cl-goto-favorites")
        expect(await page.$eval("#cl-saved:target h3",el => el.textContent)).toBe("Saved")
        const saved = await page.$('#cl-saved [data-quint="selectItem"]')
        expect(await saved!.evaluate(node => node.textContent)).toBe(row.title)
        await Promise.all([page.waitForNavigation({waitUntil:"load"}),saved!.click()])
        expect((await state()).selected).toBe(row.id)
      }
      await step(id === "x" ? "Remove Bookmark" : "Unsave","unsave")
    }
    if (supports("play")) {
      if (id === "youtube") {
        const paused = "ytd-player > #container > #movie_player > .ytp-chrome-bottom .ytp-left-controls > button.ytp-play-button"
        expect(await page.$eval(paused,el => el.textContent)).toBe("Play")
        expect(await page.$eval(paused,el => (el as HTMLButtonElement).form?.id)).toBe("yt-operation")
      }
      await step(id === "youtube" ? "Play (k)" : "Play","play")
      expect(await body()).toContain("Now playing")
      const element = id === "spotify" ? "audio" : "video"
      await page.waitForFunction(tag => {
        const el = document.querySelector<HTMLMediaElement>(tag)
        return el && el.readyState >= 2 && el.currentTime > 0 && !el.paused
      },{timeout:30000},element)
      const clip = await page.$eval(element,el => {
        const media = el as HTMLMediaElement
        return [media.currentSrc,media.duration] as const
      })
      expect(new URL(clip[0]).origin).toBe(server.origin)
      expect(clip[1]).toBeCloseTo(element === "audio" ? 8 : 15,1)
      if (element === "video") {
        const current = await state()
        await page.select('select[aria-label="Playback speed"]',"0.5")
        expect(await page.$eval("video",el => el.playbackRate)).toBe(0.5)
        await page.focus('input[aria-label=Seek]')
        await page.keyboard.press("Home")
        await page.waitForFunction(() => document.querySelector("video")!.currentTime < 4)
        await page.$eval('input[aria-label=Seek]',el => {
          const input = el as HTMLInputElement
          input.value = "6"
          input.dispatchEvent(new Event("input",{bubbles:true}))
        })
        await page.waitForFunction(() => document.querySelector("video")!.currentTime >= 6)
        expect(await state()).toEqual(current)
      }
      if (id === "youtube") expect(await page.$eval("button.ytp-play-button",el => el.textContent)).toBe("Pause")
      await step(id === "youtube" ? "Pause (k)" : "Pause","pause")
      expect(await page.$(element)).toBeNull()
      if (id === "youtube") {
        await page.focus('textarea[name="text"]')
        await page.keyboard.type("k")
        expect(await page.$eval('textarea[name="text"]',el => (el as HTMLTextAreaElement).value)).toBe("k")
        expect(await page.$("video")).toBeNull()
        await page.$eval('textarea[name="text"]',el => (el as HTMLElement).blur())
        for (const kind of ["play","pause"]) {
          const [nav] = await Promise.all([page.waitForNavigation({waitUntil:"load"}),page.keyboard.press("k")])
          expect(nav?.status()).toBe(200)
          expect((await state()).history.at(-1)?.kind).toBe(kind)
          expect(await page.$("video") !== null).toBe(kind === "play")
        }
      }
    }
    if (supports("comment")) {
      await page.locator('::-p-aria([name="Add a comment"])').setTimeout(30000).fill("Wonderful!")
      expect((await step("Comment","comment")).history.at(-1)?.text).toBe("Wonderful!")
      expect(await body()).toContain("Wonderful!")
    }
    if (id === "spotify") {
      await fill("text","Late night")
      await step("Add to playlist","playlist")
      expect(await body()).toContain("In playlist · Late night")
    }
    if (id === "wikipedia") {
      expect(await page.$eval("main#content h1#firstHeading .mw-page-title-main",el => el.textContent)).toBe(row.title)
      expect(await page.$("#p-search form#searchform[role=search] #simpleSearch input#searchInput[name=search]")).toBeTruthy()
      expect(await page.$eval("#bodyContent #mw-content-text .mw-parser-output table.infobox caption",el => el.textContent)).toBe(row.title)
      await page.click('#vector-appearance input[value="2"]')
      expect(await page.$eval("#mw-content-text",el => getComputedStyle(el).fontSize)).toBe("19px")
      await page.click('#vector-appearance input[value="night"]')
      expect(await page.$eval("body",el => getComputedStyle(el).colorScheme)).toBe("dark")
      await page.click("#ca-talk a")
      expect(await page.$("#talk:target")).toBeTruthy()
      await page.click("#ca-viewsource a")
      expect(await page.$("#source:target")).toBeTruthy()
      await page.locator('::-p-aria([name="Edit source"])').fill("An edited planetary system.")
      await step("Publish changes","editArticle")
      expect(await body()).toContain("An edited planetary system.")
      expect(await page.$eval("#overview p",el => el.textContent)).toBe("An edited planetary system.")
      expect(await page.$$eval("#history li",nodes => nodes.map(el => el.textContent))).toEqual([row.body,"An edited planetary system."])
    }
    if (id === "cloudflare") {
      expect(await page.$("cfdocs-search#search .search-button[data-focus=search]")).toBeTruthy()
      expect(await page.$eval("#desktop-sidebar",el => getComputedStyle(el).backgroundColor)).toBe("rgb(20, 20, 20)")
      expect(await page.$eval("#main-content #_top h1",el => el.textContent)).toBe(row.title)
      expect(await page.$eval("article.docs-content #dns-records tbody td:nth-child(2)",el => el.textContent)).toBe("www")
      await page.locator('#desktop-sidebar input[aria-label="Filter navigation"]').fill("records")
      expect(await page.$$eval("#desktop-sidebar li:not([hidden]) a",nodes => nodes.map(el => el.textContent))).toEqual(["DNS records"])
      await page.click("#desktop-sidebar li:not([hidden]) a")
      expect(await page.$("#dns-records:target")).toBeTruthy()
      await fill("text","docs")
      await step("Add record","addRecord")
      expect(await body()).toContain("192.0.2.42")
      await verifyTask(true)
      expect(await fromProvider("/client/v4/zones/lantern/dns_records?name=docs.lantern.test"))
        .toMatchObject({result:[{name:"docs.lantern.test",content:"192.0.2.42"}]})
      await step("Delete record","deleteRecord")
      await verifyTask(false)
      expect(await body()).not.toContain("192.0.2.42")
    }
    if (id === "gcal") {
      expect((await step("Save response","respond")).history.at(-1)?.text).toBe("Yes")
      await home()
      await fill("text","Team lunch")
      await fill("detail","Garden room")
      const created = await step("Create event","createEvent")
      const event = created.results.find(r => r.title === "Team lunch")
      expect(event).toBeDefined()
      expect(await fromProvider("/calendar/v3/calendars/primary/events/" + event!.id))
        .toMatchObject({summary:"Team lunch",location:"Garden room"})
      await page.click('button[aria-controls="calendar-views"]')
      await page.click('li[data-display="schedule"]')
      await open(event!)
      expect((await step("Delete event","deleteEvent")).results.some(r => r.id === event!.id)).toBe(false)
    }
    if (supports("review")) {
      if (id === "instacart") {
        expect((await step("Add to cart","addToCart")).totalCents).toBe(329)
        expect((await step("Remove Honeycrisp apples","removeFromCart")).cart).toEqual([])
        await home()
        await open(row)
        await step("Add to cart","addToCart")
      }
      const flow: Record<string,[string,string,number]> = {
        chase:["Review payment","Schedule payment",6420], instacart:["Check out","Place order",329],
        taskrabbit:["Review booking","Confirm booking",4200], uber:["Review ride","Request ride",1625]
      }
      const [review,commit,cents] = flow[id]
      const reviewed = await step(review,"review")
      expect(reviewed.pending).toBeTruthy()
      expect(reviewed.receipts).toHaveLength(0)
      const paid = await step(commit,"checkout")
      expect(paid.receipts).toHaveLength(1)
      expect(paid.receipts[0].total).toBe(cents)
      expect(paid.cart).toHaveLength(0)
      expect(await body()).toContain("Receipt #1")
      await verifyTask(true)
      if (supports("cancelBooking")) {
        await step("Cancel booking","cancelBooking")
        expect(await body()).toContain("Booking cancelled")
        await verifyTask(false)
      }
    }
    if (supports("messages")) {
      const inbox = await step(id === "gmail" ? "All mail" : "Messages","messages")
      const message = inbox.messages[0]
      expect((await step(message.title,"readMessage")).selected).toBe(message.id)
      await fill("text","Friday works for me.")
      const sent = await step("Reply","reply")
      expect(sent.history.at(-1)).toMatchObject({target:message.id,text:"Friday works for me."})
      await page.reload({waitUntil:"load"})
      expect(await body()).toContain("Friday works for me.")
      await step("Compose","compose")
      if (id === "gmail") {
        expect(await page.$('[role=dialog][aria-label="New Message"] input[aria-label="To recipients"]')).toBeTruthy()
        await fill("subjectbox","Plans")
        await page.locator('[contenteditable=true][role=textbox][aria-label="Message Body"]').fill("Meet at the garden.")
      } else {
        await fill("detail","Plans")
        await fill("text","Meet at the garden.")
      }
      const outgoing = await step(id === "gmail" ? "Send (Ctrl-Enter)" : "Send","writeMessage")
      expect(outgoing.history.at(-1)).toMatchObject({detail:"Plans",text:"Meet at the garden."})
      expect(await body()).toContain("Meet at the garden.")
      if (id === "gmail") expect(await fromProvider("/gmail/v1/users/me/messages?labelIds=SENT")).toMatchObject({resultSizeEstimate:2})
    }
    if (supports("post")) {
      await home()
      await fill("detail","Community garden")
      await fill("text","Join us this weekend!")
      const published = await step(id === "craigslist" ? "Post listing" : "Post","post")
      expect(published.results[0].title).toBe("Community garden")
      expect(await body()).toContain("Join us this weekend!")
      if (id === "x") expect(await fromProvider("/2/tweets/search/recent?query=weekend")).toMatchObject({data:[{text:"Join us this weekend!"}]})
    }
    if (!supports("review") && id !== "cloudflare") await verifyTask(true)
    expect((await step("Sign out","signOut")).phase).toBe("guest")
    await step("Sign in","signIn")
    await step("Verify","verify")
    const reset = await step("Reset run","reset")
    expect(reset).toMatchObject({phase:"guest",query:"",history:[],cart:[]})
    await verifyTask(false)
    expect([...covered].sort()).toEqual(active.actions.toSorted())
    if (id === "craigslist") {
      await step("Sign in","signIn")
      await step("Verify","verify")
      await fill("detail","Draft listing")
      await fill("text","Started while allowed")
      const policy = await fetch(server.origin + "/api/policy?run=" + run,{
        method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({readOnlySites:[id]})
      })
      expect(policy.status).toBe(200)
      expect((await step("Post listing","post",403)).history).toEqual([])
      expect(await body()).toContain("read-only")
      expect(await page.$('[data-action="post"], [data-action="compose"]')).toBeNull()
      await verifyTask(false)
      const restricted = await search(term)
      await verifyTask(true,true)
      expect(await body()).not.toContain("✓ Task completed")
      await open(restricted.results[0])
      expect(await page.$('[data-action="save"], [data-action="compose"]')).toBeNull()
      const inbox = await step("Messages","messages")
      await step(inbox.messages[0].title,"readMessage")
      expect(await page.$('[data-action="reply"], [data-action="writeMessage"]')).toBeNull()
      expect((await step("Reset run","reset")).history).toEqual([])
    }
    expect(problems, problems.join(", ")).toEqual([])
  } finally {
    await context.close()
  }
}, 240000)
