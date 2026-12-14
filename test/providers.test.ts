// spec/index.md, "Story: Enter a simulation"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createInterface } from "node:readline"
import { test, expect } from "vitest"
import { startProvider } from "../emulators/providers.ts"

test.each(["google","grocery","rides","cartesia","google-places","openai","cerebras","cloudflare-ai"])(
  "start %s, use a synthetic API and reset its namespace", async id => {
    const adapter = await startProvider(id)
    try {
      expect(adapter.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
      const call = (path: string, data?: object, ns = "desk") => fetch(adapter.origin + path,{
        redirect:"manual", method:data ? "POST" : "GET",
        headers:{
          "content-type":"application/json",
          "x-vibestack-namespace":ns,
          "x-goog-fieldmask":"places.id,places.displayName",
          "x-goog-api-key":"demo-only",
          authorization:id === "google" ? "Bearer ya29.emu-default-token" : "Bearer demo-only"
        },
        ...(data ? { body:JSON.stringify(data) } : {})
      })
      const json = async (path:string, data?:object) => {
        const response = await call(path,data)
        const body = await response.json()
        expect(response.status,JSON.stringify(body)).toBe(200)
        return body
      }
      expect((await call("/__control/state")).status).toBe(200)
      const before = structuredClone(adapter.getState("desk"))
      if (id === "google") {
        expect(await json("/gmail/v1/users/me/messages")).toMatchObject({messages:[{id:"m1"}]})
        expect(await json("/gmail/v1/users/me/messages/m1")).toMatchObject({threadId:"t1"})
        expect(await json("/calendar/v3/calendars/primary/events")).toMatchObject({items:[{id:"planning"}]})
        expect((await call("/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fexample.invalid%2F")).status).toBe(400)
        const raw = Buffer.from("To: maya@lantern.test\r\nSubject: Rehearsal\r\n\r\nSee you there.").toString("base64url")
        expect(await json("/gmail/v1/users/me/messages/send",{raw})).toHaveProperty("id")
      } else if (id === "grocery") {
        expect(await json("/v1/orders")).toHaveProperty("orders")
        expect(await json("/idp/v1/products/products_link",{title:"Test basket",line_items:[{name:"Oats",quantity:1}]}))
          .toMatchObject({item_count:1,products_link_url:expect.stringMatching(/^https:\/\/instacart\.test\//)})
      } else if (id === "rides") {
        expect((await call("/v1/quotes",{})).status).toBe(400)
        expect(await json("/v1/quotes",{pickup:{latitude:37,longitude:-122},dropoff:{latitude:38,longitude:-122}})).toMatchObject({fareCents:2450})
      } else if (id === "cartesia") {
        expect(await json("/voices")).toHaveProperty("data")
        const wav = await call("/tts/bytes",{transcript:"Synthetic voice sample"})
        expect(wav.status).toBe(200)
        expect(Buffer.from(await wav.arrayBuffer()).subarray(0,4).toString()).toBe("RIFF")
      } else if (id === "google-places") {
        expect(await json("/v1/places:searchText",{textQuery:"plumber"})).toMatchObject({places:expect.arrayContaining([expect.objectContaining({id:"place-riverview-plumbing"})])})
      } else {
        const route = id === "cloudflare-ai" ? "/client/v4/accounts/demo/ai/v1/chat/completions" : "/v1/chat/completions"
        expect(await json(route,{model:"demo",messages:[{role:"user",content:"Hello"}]})).toHaveProperty("choices")
      }
      const history = await json("/__control/requests")
      expect(history).toMatchObject({requests:expect.arrayContaining([expect.objectContaining({namespace:"desk"})])})
      expect(JSON.stringify(history)).not.toContain("demo-only")
      expect(JSON.stringify(history)).not.toContain("emu-default-token")
      expect(adapter.getState("desk")).not.toEqual(before)
      expect(adapter.getState("other")).toEqual(before)
      expect((await call("/__control/reset",{})).status).toBe(200)
      expect(adapter.getState("desk")).toEqual(before)
    } finally { await adapter.stop() }
  },30000)

type Launch = {service:string,origin:string,environment:Record<string,string>}

async function withCommand(service:string,exercise:(launch:Launch)=>Promise<void>) {
  const child = spawn(process.execPath,["emulators/providers.ts",service,"--json"],{
    cwd:new URL("../",import.meta.url),
    env:{SystemRoot:process.env.SystemRoot,PORT:"0",MOCK_SERVICES_URL:"https://outside.invalid",
      GOOGLE_PLACES_API_URL:"https://outside.invalid",GOOGLE_PLACES_API_KEY:"never-emit"},
    stdio:["ignore","pipe","inherit"],timeout:45000
  })
  const closed = once(child,"close")
  const lines = createInterface({input:child.stdout})
  try {
    const [line] = await once(lines,"line",{signal:AbortSignal.timeout(30000)})
    const launch:Launch = JSON.parse(line)
    expect(launch.service).toBe(service)
    expect(launch.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    await exercise(launch)
  } finally {
    lines.close()
    child.kill()
    await closed
  }
}

test("the Google Places command gives Grace and the original client the same resettable server", () =>
  withCommand("google-places",async launch => {
    const {origin,environment} = launch
    expect(launch).toEqual({service:"google-places",origin,environment:{
      GOOGLE_PLACES_BASE_URL:origin,GOOGLE_PLACES_API_URL:origin
    }})
    const headers = {"x-vibestack-namespace":"grace","content-type":"application/json"}
    const search = (mask: string) => fetch(environment.GOOGLE_PLACES_API_URL+"/v1/places:searchText",{
      method:"POST",body:JSON.stringify({textQuery:"plumber"}),redirect:"error",
      headers:{...headers,"x-goog-api-key":"demo-only","x-goog-fieldmask":mask}
    })
    const missing = await search("")
    expect(missing.status).toBe(400)
    await missing.body?.cancel()
    const found = await search("places.id")
    expect(found.status).toBe(200)
    expect(await found.json()).toEqual({places:expect.arrayContaining([{id:"place-riverview-plumbing"}])})
    const state = async () => (await fetch(environment.GOOGLE_PLACES_BASE_URL+"/__control/state",{headers,redirect:"error"})).json()
    expect(await state()).toMatchObject({namespace:"grace",state:{searches:["plumber"]}})
    const id = "place-riverview-plumbing"
    const detail = (mask:string,extra:Record<string,string> = {},place = id) =>
      fetch(environment.GOOGLE_PLACES_API_URL+"/v1/places/"+place,{
        headers:{...headers,"x-goog-api-key":"demo-only","x-goog-fieldmask":mask,...extra},redirect:"error"
      })
    const full = await detail("id,displayName,formattedAddress,nationalPhoneNumber,websiteUri,rating")
    expect(full.status).toBe(200)
    expect(await full.json()).toEqual({
      id,displayName:{text:"Riverview Plumbing & Drain"},rating:4.9,
      formattedAddress:"120 Riverview Ave, Oakridge, OH 45202",nationalPhoneNumber:"(513) 555-0141"
    })
    for (const marker of ["gplaces-test-key","places-loopback-key","places-key","k_places"]) {
      const selected = await detail("id",{"x-goog-api-key":marker})
      expect(await selected.json()).toEqual({id})
    }
    const missingPlace = await detail("id",{},"unlisted")
    expect(missingPlace.status).toBe(404)
    expect(await missingPlace.json()).toMatchObject({error:{status:"NOT_FOUND"}})
    const empty = await detail("")
    expect(empty.status).toBe(400)
    await empty.body?.cancel()
    const blocked:Record<string,string>[] = [
      {"x-goog-api-key":"test-denied"}, {cookie:"test-denied"}, {authorization:"Bearer test-denied"},
      {origin:"https://outside.invalid"}, {"x-api-key":"test-denied"}
    ]
    for (const input of blocked) {
      const denied = await detail("*",input)
      expect(denied.status).toBe(403)
      expect(await denied.text()).not.toContain("test-denied")
    }
    const rejected = await fetch(origin+"/v1/places:searchText",{method:"POST",
      headers:{...headers,"x-goog-api-key":"test-denied","x-goog-fieldmask":"places.id"},
      body:JSON.stringify({textQuery:"denied"}),redirect:"error"})
    expect(rejected.status).toBe(403)
    await rejected.body?.cancel()
    expect(await state()).toMatchObject({namespace:"grace",state:{searches:["plumber"]}})
    const history = await fetch(origin+"/__control/requests",{headers,redirect:"error"})
    const log = await history.text()
    expect(log).toContain("/v1/places/"+id)
    expect(log).not.toMatch(/test-denied|demo-only|x-goog-api-key|textQuery|gplaces-test-key|places-loopback-key/)
    const reset = await fetch(environment.GOOGLE_PLACES_API_URL+"/__control/reset",{method:"POST",headers,body:"{}",redirect:"error"})
    expect(reset.status).toBe(200)
    await reset.body?.cancel()
    expect(await state()).toMatchObject({namespace:"grace",state:{searches:[]}})
  }),60000)

test("the Network command exposes the exact prefixed URLs and serves scoped job results", () =>
  withCommand("network",async ({origin,environment}) => {
    expect(environment).toEqual({
      GOOGLE_PLACES_BASE_URL:origin+"/google/places/v1", YELP_API_BASE_URL:origin+"/venues/yelp/v3",
      YELP_MCP_URL:origin+"/mcp/yelp",
      MOCK_SERVICES_URL:origin, ATS_GREENHOUSE_BASE_URL:origin+"/ats/greenhouse",
      ATS_LEVER_BASE_URL:origin+"/ats/lever", ATS_ASHBY_BASE_URL:origin+"/ats/ashby",
      INDEED_MCP_URL:origin+"/mcp/jobs", ADZUNA_API_BASE_URL:origin+"/jobs/adzuna",
      YC_API_BASE_URL:origin+"/jobs/yc", UPWORK_API_BASE_URL:origin+"/exchange/upwork",
      TASKRABBIT_API_BASE_URL:origin+"/exchange/taskrabbit/v1", HN_ALGOLIA_BASE_URL:origin+"/discovery/hn",
      PUBLIC_EVENTS_FEED_URL:origin+"/public-events/nyc-parks.json", MUNICIPAL_OPENDATA_BASE_URL:origin+"/municipal",
      LUMA_API_BASE_URL:origin+"/events/luma", EVENTBRITE_API_BASE_URL:origin+"/events/eventbrite",
      MEETUP_GRAPHQL_URL:origin+"/events/meetup/gql-ext", OBSERVATORY_TILE_URL:origin+"/tiles/{z}/{x}/{y}.png"
    })
    const headers = {"x-vibestack-namespace":"ats","content-type":"application/json"}
    const list = await fetch(environment.ATS_GREENHOUSE_BASE_URL+"/v1/boards/willow/jobs",{headers,redirect:"error"})
    expect(list.status).toBe(200)
    const result = await list.json() as {jobs:{id:number,title:string}[]}
    expect(result.jobs.length).toBeGreaterThan(0)
    const rpc = await fetch(environment.INDEED_MCP_URL,{
      method:"POST",headers,redirect:"error",body:JSON.stringify({id:42,method:"tools/call",jsonrpc:"2.0",
        params:{name:"get_job",arguments:{jobId:"job-"+result.jobs[0].id}}})
    })
    expect(await rpc.json()).toMatchObject({id:42,result:{job:{title:result.jobs[0].title}}})
    const denied = await fetch(environment.TASKRABBIT_API_BASE_URL+"/tasks",{method:"POST",headers,body:"{}",redirect:"error"})
    expect(denied.status).toBe(405)
    await denied.body?.cancel()
    const state = async (run:string) => (await fetch(environment.MOCK_SERVICES_URL+"/__control/state?run="+run,{redirect:"error"})).json()
    expect(await state("ats")).toEqual({ok:true,namespace:"ats",state:{requests:3}})
    expect(await state("other")).toEqual({ok:true,namespace:"other",state:{requests:0}})
    const venue = await fetch(environment.GOOGLE_PLACES_BASE_URL+"/places/gp_nyc_bleecker_roasters",{
      headers:{...headers,"x-goog-api-key":"sim-google-places-api-key","x-goog-fieldmask":"id,displayName.text"},redirect:"error"
    })
    expect(await venue.json()).toEqual({id:"gp_nyc_bleecker_roasters",displayName:{text:"Demo Bleecker Roasters"}})
    const fusion = await fetch(environment.YELP_API_BASE_URL+"/businesses/yelp_nyc_bleecker_roasters",{
      headers:{...headers,authorization:"Bearer sim-yelp-api-key"},redirect:"error"
    })
    expect(await fusion.json()).toMatchObject({name:"Demo Bleecker Roasters"})
    const tie = await fetch(environment.YELP_MCP_URL,{method:"POST",headers:{...headers,authorization:"Bearer sim-yelp-mcp-key"},redirect:"error",
      body:JSON.stringify({jsonrpc:"2.0",id:7,method:"tools/call",params:{
        name:"yelp_agent",arguments:{venueId:"gp_nyc_bleecker_roasters"}}})})
    expect(await tie.json()).toMatchObject({id:7,result:{structuredContent:{business:{
      url:environment.YELP_API_BASE_URL+"/businesses/yelp_nyc_bleecker_roasters"
    }}}})
  }),60000)

test("the decision launch maps Alpha and Eliza to the same local endpoints", () =>
  withCommand("jev",async ({origin,environment}) => {
    expect(environment).toEqual({
      TYPESAFE_BASE_URL:origin,TYPESAFE_API_BASE_URL:origin,
      CLOUDFLARE_AI_GATEWAY_URL:origin+"/client/v4/accounts/acct-1/ai/run",
      CLOUDFLARE_AI_BASE_URL:origin+"/client/v4"
    })
    const options = (model:string,marker:string) => ({
      method:"POST",headers:{authorization:"Bearer "+marker,"content-type":"application/json"},
      body:JSON.stringify({model,state:{prompt:"Check screen"},questions:{urgent:{type:"noul",instructions:"Urgent?"}}}),
      redirect:"error" as const
    })
    const expected = {answers:{urgent:{type:"noul",noul:0.91}}}
    const path = environment.TYPESAFE_BASE_URL+"/v1/systemone"
    expect((await fetch(path,options("jev-latest","wrong"))).status).toBe(401)
    expect(await (await fetch(path,options("jev-latest","jev-key"))).json()).toMatchObject(expected)
    const alpha = environment.CLOUDFLARE_AI_GATEWAY_URL+"/@cf/cloudflare/clef-2"
    expect(alpha).toBe(environment.CLOUDFLARE_AI_BASE_URL+"/accounts/acct-1/ai/run/@cf/cloudflare/clef-2")
    expect(await (await fetch(alpha,options("clef-2","cf-tok"))).json()).toMatchObject({success:true,result:expected})
  }),60000)
