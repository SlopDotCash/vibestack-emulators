// spec/index.md, "Story: Find and select"
import { createHash } from "node:crypto"
import { expect, test } from "vitest"
import { startTwins } from "../src/server.ts"

test("the directory and API identify all nine pinned upstream catalogs", async () => {
  const server = await startTwins({port:0})
  try {
    expect(await (await fetch(server.origin)).text()).toContain("/api/upstream")
    const path = "/guide?run=sample"
    expect(await (await fetch(server.origin + "/?run=sample")).text()).toContain(path)
    const guide = async () => (await fetch(server.origin + path)).text()
    const initial = await guide()
    expect(initial).toContain("256 available site and action combinations")
    expect(initial).toContain("/references?run=sample")
    expect(initial).toContain("pnpm gallery")
    expect(initial).toContain("dist/gallery/index.html")
    const reference = (path: string) => fetch(server.origin + path)
    const page = await (await reference("/references?run=sample&site=facebook")).text()
    expect(page).toContain("/sites/facebook/?run=sample")
    expect(page).toContain("<b>1</b> site</div>")
    expect(page).toContain("div.x1jx94hy.x1c9tyrk")
    expect(page).not.toContain("/sites/youtube/?run=sample")
    expect((await reference("/api/references?site=unknown")).status).toBe(404)
    const publicData = await (await reference("/api/references")).json() as {
      sites: {id:string,wholePageParity:string,captures:{sha256:string,records:{attributes: Record<string,string>}[]}[]}[]
    }
    expect(publicData.sites).toHaveLength(17)
    expect(publicData.sites.every(s => s.wholePageParity === "unverified")).toBe(true)
    const captures = publicData.sites.flatMap(s => s.captures)
    expect(captures.length).toBeGreaterThanOrEqual(10)
    for (const capture of captures) {
      expect(capture.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(capture.records.length).toBeGreaterThan(0)
      for (const row of capture.records)
        expect(Object.keys(row.attributes).some(key => /^(?:src|value|href|style|action|on.*)$/i.test(key))).toBe(false)
    }
    expect(initial).toContain("VIBESTACK_EMULATORS_DIR")
    expect(initial).toContain("pnpm twins --tasks --json")
    expect(initial).toContain("TRButton-Root[data-testid=searchButton][type=submit]")
    const catalog = (await (await fetch(server.origin + "/api/catalog")).json()) as {sites: {id:string,actions:string[]}[]}
    for (const {id,actions} of catalog.sites) {
      const entry = initial.split(`<details id="${id}">`)[1].split("</details>")[0]
      expect(entry).toContain("/sites/" + id + "/?run=sample")
      expect(entry).toContain("/api/" + id + "/state?run=sample")
      for (const action of actions) expect(entry).toContain(`<code>${action}</code>`)
    }
    expect((await fetch(server.origin + "/api/policy?run=sample",{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({readOnlySites:["craigslist"]})
    })).status).toBe(200)
    const limited = (await guide()).split('<details id="craigslist">')[1].split("</details>")[0]
    expect(limited).toContain("Read only")
    expect(limited).not.toContain("<code>post</code>")
    expect(limited).toContain("Use search for read-only research.")
    const marks = await (await fetch(server.origin + "/marks/index.json")).json() as {id:string,format:string,url:string,sha256:string}[]
    expect(new Set(marks.map(m => m.id)).size).toBe(16)
    for (const mark of marks) {
      const file = await fetch(server.origin + "/marks/" + mark.id + "." + mark.format)
      expect(file.headers.get("content-type")).toMatch(/^image\//)
      expect(file.headers.get("content-security-policy")).toContain("sandbox")
      expect(new URL(mark.url).protocol).toBe("https:")
      expect(createHash("sha256").update(new Uint8Array(await file.arrayBuffer())).digest("hex")).toBe(mark.sha256)
    }
    expect((await fetch(server.origin + "/marks/unknown.svg")).status).toBe(404)
    const response = await fetch(server.origin + "/api/upstream")
    const { projects, entries, sources } = await response.json() as {
      sources: Record<string,string>, projects: { id:string, revision:string }[], entries: { key:string, files:string[], missing?:string[] }[]
    }
    expect(projects.map(p => p.id).sort()).toEqual(["alpha","autogtm","billworld","eliza","grace","slop.tech","slopdotcash","thenetwork","vibestack"])
    for (const project of projects) {
      expect(project.revision).toMatch(/^[a-f0-9]{40}$/)
      expect(entries.some(e => e.key.startsWith(project.id + "/"))).toBe(true)
    }
    expect(new Set(entries.map(e => e.key)).size).toBe(entries.length)
    for (const entry of entries) {
      expect(entry.missing).toBeUndefined()
      expect(entry.files.length).toBeGreaterThan(0)
      for (const path of entry.files) {
        expect(path).not.toMatch(/(^\/|\.\.|\\|:)/)
        expect(sources[entry.key.split("/")[0] + "/" + path]).toMatch(/^[0-9a-f]{40}$/)
      }
    }
    const query = async (term: string) => (await fetch(server.origin + "/registry?run=sample&q=" + encodeURIComponent(term))).text()
    const registry = await query("grace/grocery")
    expect(registry).toContain("pnpm provider google")
    expect(registry).toContain("pnpm gtm:provider apollo")
    expect(registry).not.toContain("pnpm provider apollo")
    expect(registry).toContain("node emulators/gtm/service.ts marketing")
    expect(registry).toContain("node emulators/providers.ts google")
    expect(registry).toContain("Restart the server")
    expect(registry).toContain("pnpm slop:provider github")
    expect(registry).toContain("pnpm slop:provider orbio")
    expect(registry).not.toContain("pnpm provider orbio")
    const launch = await (await fetch(server.origin + "/api/emulators")).json() as {
      services: {service:string,startCommand:string,healthPath:string,baseUrlEnv:string}[]
      baseUrlAliases: Record<string,string[]>
      baseUrlPaths: Record<string,Record<string,string>>
      ownerServices: {key:string,startCommand:string}[]
    }
    expect(launch.baseUrlAliases).toEqual({
      jev:["TYPESAFE_API_BASE_URL"],
      "google-places":["GOOGLE_PLACES_API_URL"],"connectivity-check":["VITE_CONNECTIVITY_CHECK_BASE_URL"],
      google:["VITE_GOOGLE_API_BASE_URL"],grocery:["INSTACART_BASE_URL"]
    })
    expect(launch.services.find(row => row.service === "google-places")?.baseUrlEnv).toBe("GOOGLE_PLACES_BASE_URL")
    expect(registry).toContain("node emulators/providers.ts google-places --json")
    for (const name of Object.values(launch.baseUrlAliases).flat()) expect(registry).toContain("<code>"+name+"</code>")
    expect(new Set(launch.services.map(s => s.service)).size).toBe(31)
    expect(launch.services.find(row => row.service === "network")?.baseUrlEnv).toBe("MOCK_SERVICES_URL")
    expect(launch.baseUrlPaths.jev).toEqual({
      CLOUDFLARE_AI_GATEWAY_URL:"/client/v4/accounts/acct-1/ai/run",CLOUDFLARE_AI_BASE_URL:"/client/v4"
    })
    expect(registry).toContain("node emulators/providers.ts jev --json")
    expect(launch.baseUrlPaths.network.OBSERVATORY_TILE_URL).toBe("/tiles/{z}/{x}/{y}.png")
    expect(registry).toContain("node emulators/providers.ts network --json")
    for (const [name,path] of Object.entries(launch.baseUrlPaths.network)) {
      expect(registry).toContain("<code>"+name+"</code>")
      expect(registry).toContain("<code>{origin}"+path+"</code>")
    }
    for (const id of ["radio","connectivity-check","redis-rest","open-meteo","nominatim","met","google-maps"]) {
      expect(registry).toContain("pnpm provider " + id)
      expect(launch.services.find(row => row.service === id)?.startCommand).toBe("node emulators/providers.ts " + id)
    }
    for (const {startCommand,healthPath,baseUrlEnv} of launch.services) {
      expect(registry).toContain(startCommand)
      expect(registry).toContain(healthPath)
      expect(registry).toContain(baseUrlEnv)
    }
    expect(launch.ownerServices.map(s => s.key)).toEqual(["slopdotcash/slopbot","autogtm/lab"])
    for (const service of launch.ownerServices) {
      expect(registry).toContain(service.startCommand)
      expect(entries.some(entry => entry.key === service.key)).toBe(true)
    }
    expect(registry).toContain("http://127.0.0.1:47850/health")
    expect(registry).toContain("http://127.0.0.1:19105/__control/state")
    expect(registry).toContain("pnpm upstream grace/grocery --github --export")
    expect(registry).toContain('pnpm upstream --pack "$HOME/vibestack-sources"')
    expect(registry).toContain('pnpm upstream --from "$HOME/vibestack-sources" --verify')
    expect(registry).toContain('pnpm upstream grace/grocery --from "$HOME/vibestack-sources" --export')
    expect((await fetch(server.origin + "/inventory.json")).status).toBe(404)
    expect(registry).not.toContain("pnpm upstream alpha/")
    expect(registry).toContain("/?run=sample")
    const empty = await query("<h1>injected</h1>")
    expect(empty).not.toContain("<h1>injected</h1>")
    expect(empty).toContain("0 of " + entries.length + " entries")
  } finally { await server.close() }
})
