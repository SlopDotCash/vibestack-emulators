import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { startTwins } from "../src/server.vibe"
import { providers, startProvider } from "../emulators/providers.vibe"
import { discoverWebsiteTwins, practiceTasks } from "./consumer.mjs"
import { dataServices } from "../emulators/data/index.vibe"
import { verifySlack } from "./slack.mjs"
import { verifyDecisions } from "./decisions.mjs"
import { exampleServices, verifyExample } from "./examples.mjs"
import { verifyRequestLog } from "./request-log.mjs"
import { runDataSmoke } from "./data.mjs"
import { runPlatformSmoke } from "./platform.mjs"

const file = path => new URL("../"+path,import.meta.url)
const { name, scripts, devDependencies } = JSON.parse(readFileSync(file("package.json"),"utf8"))
const full = name === "vibestack-emulators"
const { entries } = JSON.parse(readFileSync(file("emulators/manifest.json"),"utf8"))
const services = entries.filter(e => e.service !== "websites")
assert.deepEqual(entries.filter(e => e.kind === "website").map(e => e.service),["websites"])
assert.equal(services.length,full ? 110 : 90)
for (const id of ["instantly", "engagement", "outreach"]) {
  assert.equal(services.filter(entry => entry.service === id).length,full ? 1 : 0,id)
}
assert.ok(devDependencies.vitest && devDependencies["puppeteer-core"])
assert.match(scripts["test:browser"],/--outputFile\.json=dist\/browser\.json\b/)
for (const path of ["qa/browser-report.mjs","test/browser.test.ts","test/compatibility.test.ts","test/music.test.ts","test/http.test.ts","test/agent.test.mjs"]) {
  assert.ok(scripts["test:browser"].split(" ").includes(path),path)
  assert.ok(existsSync(file(path)),path)
}
assert.equal(scripts.fidelity,"node qa/fidelity.mjs")
for (const path of ["qa/fidelity.mjs","qa/fidelity-report.mjs","qa/report-ui.mjs","qa/touch.mjs","qa/touch-report.mjs","research/touch.json"]) assert.ok(existsSync(file(path)),path)
assert.equal(Boolean(scripts["gtm:provider"]),full)
assert.equal(Boolean(scripts["thenetwork:provider"]),full)
assert.equal(existsSync(file("emulators/gtm")),full)
assert.ok(existsSync(file("emulators/effect")))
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
  assert.deepEqual(launch.baseUrlPaths["google-places"],{GOOGLE_PLACES_API_URL:"/v1"})
  assert.deepEqual(launch.baseUrlAliases.plc,["BLUESKY_API_BASE_URL"])
  assert.deepEqual(launch.baseUrlPaths["webhook-sink"],{SLACK_WEBHOOK_URL:"/slack"})
  assert.equal(launch.baseUrlPaths.discovery.ATS_GREENHOUSE_BASE_URL,"/ats/greenhouse")
  assert.equal(launch.baseUrlPaths.discovery.INDEED_MCP_URL,"/mcp/jobs")
  for (const [key,path] of Object.entries(launch.baseUrlPaths.discovery)) {
    assert.ok(registry.includes(key),key)
    assert.ok(registry.includes("{origin}"+path),path)
  }
  for (const [id,names] of Object.entries(launch.baseUrlAliases)) {
    assert.ok(Object.hasOwn(providers,id),id)
    for (const name of names) assert.ok(registry.includes(name),name)
  }
  assert.deepEqual(launch.services,services.map(({service,kind,baseUrlEnv,port,healthPath,startCommand}) =>
    ({service,kind,baseUrlEnv,port,healthPath,startCommand})))
  for (const entry of services) assert.ok(registry.includes(entry.startCommand),entry.startCommand)
  for (const site of sites) {
    assert.equal(new URL(site.url).origin,server.origin)
    const response = await fetch(site.url,{redirect:"error"})
    assert.equal(response.status,200)
    assert.match(await response.text(), /data-quint="signIn"/)
  }
  // spec/index.md, "Story: Find and select"
  const scoped = {baseUrl:server.origin,run:"research"}
  const restricted = await discoverWebsiteTwins({...scoped,readOnlySites:sites.map(site => site.id)})
  const actions = new Set(["signIn","verify","signOut","reset","search","selectItem","profile","messages","readMessage"])
  let refused = 0
  for (const site of restricted.sites) {
    const plain = sites.find(entry => entry.id === site.id)
    assert.equal(site.readOnly,true)
    assert.deepEqual(site.search,plain.search)
    assert.deepEqual(site.actions,plain.actions.filter(action => actions.has(action)))
    const send = async (action,fields = {},status = 200) => {
      const response = await fetch(site.actionsUrl, {method:"POST",redirect:"error",
        headers:{"content-type":"application/json"},body:JSON.stringify({action,...fields})})
      assert.equal(response.status,status,site.id + " " + action)
      return response.json()
    }
    await send("signIn")
    await send("verify",{approved:true})
    const snapshot = await send("search",{q:"demo"})
    assert.equal(snapshot.query,"demo")
    assert.equal(snapshot.readOnly,true)
    for (const action of plain.actions.filter(name => !actions.has(name))) {
      const error = await send(action,{},403)
      assert.match(error.error,/read-only/)
      refused++
    }
    assert.deepEqual(JSON.parse(await get(site.stateUrl.slice(server.origin.length))),snapshot)
    assert.equal((await send("reset")).readOnly,true)
  }
  assert.ok(refused >= 123)
  assert.deepEqual(await discoverWebsiteTwins(scoped),restricted)
  assert.deepEqual((await discoverWebsiteTwins({baseUrl:server.origin,run:"bundle"})).sites,sites)
  process.stdout.write("Verified read-only browsing on " + restricted.sites.length + " sites and " + refused + " refused writes.\n")
  const blocked = await fetch(sites[0].resetUrl,{method:"POST",body:"{}",redirect:"error",
    headers:{"content-type":"application/json",origin:"https://outside.invalid"}})
  assert.equal(blocked.status,403)
  await blocked.body?.cancel()
} finally { await server.close() }

for (const id of exampleServices) assert.ok(Object.hasOwn(providers,id),id)
for (const id of Object.keys(providers)) {
  const provider = await startProvider(id)
  try {
    assert.match(provider.origin,/^http:\/\/127\.0\.0\.1:\d+$/)
    if (!Object.hasOwn(dataServices,id)) await verifyRequestLog(provider.origin)
    const headers = { "x-vibestack-namespace":"archive" }
    if (id === "appstore" || id === "play") {
      const request = async (path,method="GET",payload,status=200) => {
        const response = await fetch(provider.origin+path,{method,redirect:"error",headers:{...headers,"content-type":"application/json"},body:JSON.stringify(payload)})
        assert.equal(response.status,status,path)
        return response.json()
      }
      if (id === "appstore") {
        const app = (await request("/v1/apps?filter[bundleId]=test.example.orbit")).data[0]
        const build = (await request("/v1/builds?filter[app]="+app.id+"&filter[version]=2")).data[0]
        const created = await request("/v1/appStoreVersions","POST",{data:{type:"appStoreVersions",attributes:{platform:"IOS",versionString:"1.1.0"},
          relationships:{app:{data:{type:"apps",id:app.id}},build:{data:{type:"builds",id:build.id}}}}},201)
        assert.equal((await request("/v1/appStoreVersions/"+created.data.id+"/build")).data.id,build.id)
      } else {
        const base = "/androidpublisher/v3/applications/test.example.orbit/edits"
        const edit = base+"/"+(await request(base,"POST",{})).id
        const track = {track:"internal",releases:[{status:"completed",versionCodes:["1"]}]}
        await request(edit+"/tracks/internal","PUT",track)
        await request(edit+":commit","POST")
        const next = base+"/"+(await request(base,"POST",{})).id
        assert.deepEqual(await request(next+"/tracks/internal"),track)
      }
    }
    if (exampleServices.includes(id)) await verifyExample(id,provider.origin)
    if (id === "slack") await verifySlack(provider.origin)
    if (id === "jev") await verifyDecisions(provider.origin)
    if (id === "cloudflare") {
      const request = async (path,method="GET",body,extra={},status=200) => {
        const response = await fetch(provider.origin+"/client/v4"+path,{method,redirect:"error",body:JSON.stringify(body),
          headers:{...headers,authorization:"Bearer sim-cloudflare-api-token","content-type":"application/json",...extra}})
        assert.equal(response.status,status,path)
        const result = await response.json()
        assert.equal(result.success,status===200)
        return result
      }
      const base = "/accounts/"+(await request("/accounts")).result[0].id+"/r2/buckets"
      const created = await request(base,"POST",{name:"archive-logs",locationHint:"oc"})
      assert.equal(created.result.location,"oc")
      assert.deepEqual((await request(base)).result.buckets,[created.result])
      const item = base+"/archive-logs"
      await request(item,"PATCH",undefined,{"cf-r2-storage-class":"InfrequentAccess"})
      assert.equal((await request(item)).result.storage_class,"InfrequentAccess")
      await request(item,"DELETE")
      assert.equal((await request(item,"GET",undefined,{},404)).errors[0].code,10006)
    }
    if (id === "webhook-sink") {
      const deliver = (path,body) => fetch(provider.origin+path,{method:body ? "POST" : "GET",redirect:"error",
        headers:{...headers,"content-type":"application/json"},body:JSON.stringify(body)})
      const override = await deliver("/__control/response",{path:"/slack",status:503,retryAfter:0})
      assert.equal(override.status,200)
      await override.body?.cancel()
      const payload = {text:"demo: backup complete",extra:"omitted-field"}
      const first = await deliver("/slack",payload)
      assert.equal(first.status,503)
      assert.equal(first.headers.get("retry-after"),"0")
      assert.equal(await first.text(),"temporarily_unavailable")
      assert.equal(await (await deliver("/slack",payload)).text(),"ok")
      const {events} = await (await deliver("/events")).json()
      assert.deepEqual(events.map(e => [e.status,e.accepted]),[[503,false],[200,true]])
      assert.deepEqual(events[1].previews,[payload.text])
      assert.doesNotMatch(JSON.stringify(events),/omitted-field/)
    }
    if (id === "signal") {
      const call = async (path,body,expected) => {
        const reply = await fetch(provider.origin+path,{method:body ? "POST" : "GET",redirect:"error",
          headers:{...headers,"content-type":"application/json"},body:JSON.stringify(body)})
        assert.equal(reply.status,expected,path)
        return reply.json()
      }
      const initial = await call("/status",undefined,200)
      assert.equal(initial.simulated,true)
      const {messages} = await call("/messages?thread=river",undefined,200)
      const post = {to:"river",text:"I'll bring seeds.",replyTo:messages[0].id,clientMessageId:"bundle"}
      await call("/send",{...post,to:"garden"},400)
      const sent = await call("/send",post,201)
      assert.deepEqual(await call("/send",post,200),sent)
      assert.equal((await call("/status",undefined,200)).cursor,1)
      await call("/__control/reset",{},200)
      assert.deepEqual(await call("/status",undefined,200),initial)
    }
    if (id === "google-places") {
      const url = provider.origin+"/v1/places/place-riverview-plumbing"
      const details = await fetch(url,{headers:{...headers,"x-goog-api-key":"demo-only","x-goog-fieldmask":"id,rating"},redirect:"error"})
      assert.equal(details.status,200)
      assert.deepEqual(await details.json(),{id:"place-riverview-plumbing",rating:4.9})
      const barred = await fetch(url,{headers:{...headers,"x-goog-api-key":"AIzaSy"+"0".repeat(33),"x-goog-fieldmask":"*"},redirect:"error"})
      assert.equal(barred.status,400)
      await barred.body?.cancel()
    }
    if (id === "plc") {
      const resolve = await fetch(provider.origin+"/xrpc/com.atproto.identity.resolveHandle?handle=operator.example.com",{headers,redirect:"error"})
      assert.equal(resolve.status,200)
      const {did} = await resolve.json()
      assert.equal(did,"did:plc:abcdefghijklmnopqrstuvwx")
      const document = await fetch(provider.origin+"/"+did,{headers,redirect:"error"})
      assert.equal(document.status,200)
      assert.equal((await document.json()).service[0].serviceEndpoint,provider.origin)
      const posts = await fetch(provider.origin+"/xrpc/app.bsky.feed.getAuthorFeed?actor="+did+"&limit=20&filter=posts_no_replies",{headers,redirect:"error"})
      assert.equal(posts.status,200)
      const [{post}] = (await posts.json()).feed
      assert.equal(post.author.did,did)
      const replies = await fetch(provider.origin+"/xrpc/app.bsky.feed.getPostThread?uri="+encodeURIComponent(post.uri)+"&depth=1&parentHeight=0",{headers,redirect:"error"})
      assert.equal(replies.status,200)
      const {thread} = await replies.json()
      assert.deepEqual(thread.post,post)
      assert.deepEqual(thread.replies[0].post.record.reply.parent,{uri:post.uri,cid:post.cid})
    }
    if (id === "railway") {
      const query = async (query,variables) => {
        const reply = await fetch(provider.origin+"/graphql/v2",{method:"POST",redirect:"error",
          headers:{...headers,"content-type":"application/json",authorization:"Bearer sim-railway-api-token"},
          body:JSON.stringify({query,variables})})
        assert.equal(reply.status,200)
        const payload = await reply.json()
        assert.equal(payload.errors,undefined)
        return payload.data
      }
      const {projectCreate} = await query('mutation { projectCreate(input:{name:"Garden"}) { id } }')
      const {project} = await query("query Lookup($id:String!){ project(id:$id){name environments{edges{node{name}}}} }",{id:projectCreate.id})
      assert.equal(project.name,"Garden")
      assert.equal(project.environments.edges[0].node.name,"production")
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
const portable = [...new Set([...Object.keys(providers),...await runPlatformSmoke(),...gtm])]
if (full) {
  const { bootSimulationMode } = await import(file("emulators/thenetwork/index.ts"))
  const sim = await bootSimulationMode({ seed:42, port:0, installGlobalFetch:false })
  try {
    const origin = sim.env.MOCK_SERVICES_URL
    const { websites } = await (await fetch(origin + "/_mock/catalog",{redirect:"error"})).json()
    assert.equal(websites.length,25)
    for (const path of ["/_mock/health", ...websites]) {
      const response = await fetch(origin + path,{redirect:"error"})
      assert.equal(response.status,200,path)
      await response.arrayBuffer()
    }
    portable.push("thenetwork")
  } finally { await sim.stop(true) }
}
portable.sort()
assert.deepEqual(portable,services.map(e => e.service).sort())
process.stdout.write("Verified 17 websites and "+portable.length+" API servers · "+portable.join(", ")+"\n")
