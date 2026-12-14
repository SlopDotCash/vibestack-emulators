import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { startTwins } from "../src/server.ts"
import { providers, startProvider } from "../emulators/providers.ts"
import { discoverWebsiteTwins, practiceTasks } from "./consumer.mjs"
import { dataServices } from "../emulators/data/index.ts"
import { verifyDecisions } from "./decisions.mjs"
import { verifyRequestLog } from "./request-log.mjs"
import { runDataSmoke } from "./data.mjs"
import { runSlopSmoke } from "./slop.mjs"

const file = path => new URL("../"+path,import.meta.url)
const { name, scripts } = JSON.parse(readFileSync(file("package.json"),"utf8"))
const full = name === "vibestack-emulators"
const { entries } = JSON.parse(readFileSync(file("emulators/manifest.json"),"utf8"))
const services = entries.filter(e => e.service !== "websites")
assert.equal(services.length,full ? 31 : 21)
assert.equal(Boolean(scripts["gtm:provider"]),full)
assert.equal(existsSync(file("emulators/gtm")),full)
assert.equal(existsSync(file("emulators/effect")),full)
for (const entry of entries) for (const path of entry.files) assert.ok(existsSync(file(path)),path)
if (process.permission) {
  assert.ok(!existsSync(file("node_modules")))
  for (const specifier of ["effect","vibestack/emulate"]) await assert.rejects(import(specifier),{code:"ERR_MODULE_NOT_FOUND"})
}

await assert.rejects(discoverWebsiteTwins({baseUrl:"https://outside.invalid"}),/loopback/)
const server = await startTwins({port:0})
try {
  const { sites } = await discoverWebsiteTwins({baseUrl:server.origin,run:"bundle"})
  assert.equal(sites.length,17)
  assert.equal((await practiceTasks({sites,origin:server.origin,run:"bundle"})).length,17)
  const get = async path => {
    const response = await fetch(server.origin+path,{redirect:"error"})
    assert.equal(response.status,200,path)
    return response.text()
  }
  assert.match(await get("/styles.css"),/\.bar\s*\{/)
  const guide = await get("/guide?run=bundle")
  for (const phrase of ["Using the emulators","Website actions","Search"]) assert.ok(guide.includes(phrase),phrase)
  const registry = await get("/registry")
  assert.match(registry,/Source index/)
  if (full) assert.match(registry,/pnpm gtm:provider apollo/)
  else assert.doesNotMatch(registry,/pnpm gtm:provider /)
  const launch = JSON.parse(await get("/api/emulators"))
  assert.deepEqual(launch.baseUrlAliases["google-places"],["GOOGLE_PLACES_API_URL"])
  assert.equal(launch.baseUrlPaths.network.ATS_GREENHOUSE_BASE_URL,"/ats/greenhouse")
  assert.equal(launch.baseUrlPaths.network.INDEED_MCP_URL,"/mcp/jobs")
  for (const [key,path] of Object.entries(launch.baseUrlPaths.network)) {
    assert.ok(registry.includes(key),key)
    assert.ok(registry.includes("{origin}"+path),path)
  }
  for (const [id,names] of Object.entries(launch.baseUrlAliases)) {
    assert.ok(Object.hasOwn(providers,id),id)
    for (const name of names) assert.ok(registry.includes(name),name)
  }
  assert.deepEqual(launch.services,services.map(({service,kind,baseUrlEnv,port,healthPath,startCommand}) =>
    ({service,kind,baseUrlEnv,port,healthPath,startCommand})))
  for (const entry of [...services,...launch.ownerServices]) assert.ok(registry.includes(entry.startCommand),entry.startCommand)
  for (const site of sites) {
    assert.equal(new URL(site.url).origin,server.origin)
    const response = await fetch(site.url,{redirect:"error"})
    assert.equal(response.status,200)
    assert.match(await response.text(), /data-quint="signIn"/)
  }
  const blocked = await fetch(sites[0].resetUrl,{method:"POST",body:"{}",redirect:"error",
    headers:{"content-type":"application/json",origin:"https://outside.invalid"}})
  assert.equal(blocked.status,403)
  await blocked.body?.cancel()
} finally { await server.close() }

for (const id of Object.keys(providers)) {
  const provider = await startProvider(id)
  try {
    assert.match(provider.origin,/^http:\/\/127\.0\.0\.1:\d+$/)
    if (!Object.hasOwn(dataServices,id)) await verifyRequestLog(provider.origin)
    const headers = { "x-vibestack-namespace":"archive" }
    if (id === "jev") await verifyDecisions(provider.origin)
    if (id === "google-places") {
      const url = provider.origin+"/v1/places/place-riverview-plumbing"
      const details = await fetch(url,{headers:{...headers,"x-goog-api-key":"demo-only","x-goog-fieldmask":"id,rating"},redirect:"error"})
      assert.equal(details.status,200)
      assert.deepEqual(await details.json(),{id:"place-riverview-plumbing",rating:4.9})
      const barred = await fetch(url,{headers:{...headers,"x-goog-api-key":"invalid","x-goog-fieldmask":"*"},redirect:"error"})
      assert.equal(barred.status,403)
      await barred.body?.cancel()
    }
    const state = await fetch(provider.origin+"/__control/state",{headers,redirect:"error"})
    assert.equal(state.status,200,id)
    await state.json()
    const reset = await fetch(provider.origin+"/__control/reset",{method:"POST",body:"{}",redirect:"error",
      headers:{...headers,"Content-Type":"application/json"}})
    assert.equal(reset.status,200,id)
    await reset.body?.cancel()
  } finally { await provider.stop() }
}
await runDataSmoke()
const gtm = full ? await (await import("./gtm.mjs")).runGtmSmoke() : []
const portable = [...Object.keys(providers),...await runSlopSmoke(),...gtm].sort()
assert.deepEqual(portable,services.map(e => e.service).sort())
process.stdout.write("Verified 17 websites and "+portable.length+" API servers · "+portable.join(", ")+"\n")
