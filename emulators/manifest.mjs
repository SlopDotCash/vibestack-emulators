import { computeContractHash } from "vibestack/emulate"
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { resolve, relative, sep } from "node:path"
import { dataServices } from "./data/index.ts"
import { slopServices } from "./slop/serve.mjs"

const root = resolve(import.meta.dirname, "..")
const shared = "shared"
const catalog = [
  ["google", "http", "GOOGLE_API_BASE_URL", ["google","google-mime","calendar","seed-data",shared]],
  ["grocery", "http", "GROCERY_API_URL", ["grocery","seed-data",shared]],
  ["rides", "http", "RIDES_API_URL", [shared]],
  ["google-places", "maps", "GOOGLE_PLACES_BASE_URL", ["google-places"]],
  ["cloudflare-ai", "llm", "CLOUDFLARE_AI_BASE_URL", ["cloudflare-ai",shared]],
  ["cartesia", "voice", "CARTESIA_BASE_URL", ["cartesia",shared]],
  ["openai", "llm", "OPENAI_BASE_URL", ["openai",shared]],
  ["cerebras", "llm", "CEREBRAS_BASE_URL", ["cerebras",shared]]
]
const gtm = [
  ["marketing","MARKETING_BASE_URL",47833],["apollo","APOLLO_BASE_URL",47834],
  ["social","SOCIAL_BASE_URL",47835],["boards","BOARDS_BASE_URL",47836],
  ["community","COMMUNITY_BASE_URL",47837],["mail","MAIL_BASE_URL",47838],
  ["page-reels","PAGE_REELS_BASE_URL",47839],["professional","PROFESSIONAL_BASE_URL",47840],
  ["threads","THREADS_BASE_URL",47841],["pinterest","PINS_BASE_URL",47842]
]
const files = name => readdirSync(resolve(root,"emulators",name),{recursive:true,withFileTypes:true})
  .filter(entry => entry.isFile())
  .map(entry => relative(root, resolve(entry.parentPath,entry.name)).split(sep).join("/")).sort()
const fixtureServer = "emulators/data/fixture-server.ts"
const gtmFiles = [fixtureServer,...files("gtm")]
const slopFiles = files("slop")
const providerFiles = ["emulators/providers.ts","emulators/environment.ts"]
const dataFiles = [...providerFiles,...files("data")]
const entries = [{
  service:"websites", kind:"http", baseUrlEnv:"VIBESTACK_TWINS_URL", startCommand:"node src/cli.ts",
  port:4319, healthPath:"/health", notes:"Browser directory and JSON API at /api/catalog. Set ?run=NAME for isolation.",
  files:["emulators/environment.ts","spec/index.md","src/cli.ts","src/catalog.ts","src/surfaces.json","src/server.ts","src/bridge.ts","src/illustrations.ts","src/marks.ts",...files("marks"),
    ...["LICENSE.web-arena-x","LICENSE.thenetwork","LICENSE.billworld","NOTICE"].map(f => "emulators/productivity/" + f),
    ...["portal.mjs","portal.html","portal.css","NOTICE","LICENSE","assets/Wikipedia-logo-v2.png","assets/Wikipedia-logo-v2-2x.png","assets/sprite-e49fbf32.svg"].map(f => "emulators/wikipedia/" + f),
    "src/music.ts","src/music.css","src/music.js","src/billdesk.ts","src/billdesk.css","src/reference.ts","src/reference.css","src/reference.js","src/media.ts",...["solar.webm","sky.webm","eclipse.webm","meteor.webm","aurora.webm","lunar.webm","moon.ogg","summer.ogg","blue.ogg"].map(f => "src/media/" + f),"src/registry.ts","src/guide.ts","research/observations.json","research/public-surfaces.json","research/profiles.json","research/control-paths.json","research/classified-directory.json","src/page.ts","src/tasks.ts","src/buttons.html","src/controls.js","src/conversations.ts","src/conversations.css","src/social.ts","src/social.css","src/social.js","src/suggestions.js","src/styles.css","src/search.css","src/search.ts","src/tools.js",...files("controls"),"src/video.ts","src/video.css","src/video.js","src/market.ts","src/market.css","src/ride.js",...files("market"),"src/calendar.ts","src/calendar.css","src/calendar.js","src/productivity.ts","src/productivity.css","src/productivity.js","src/workspace.ts","emulators/projects.json","emulators/upstream.json","emulators/sources.json"]
}, ...catalog.map(([service,kind,baseUrlEnv,modules],index) => ({
  service, kind, baseUrlEnv, startCommand:"node emulators/providers.ts " + service, port:4320 + index, healthPath:"/__control/state",
  files:[...providerFiles,fixtureServer,...modules.map(id => "emulators/grace/" + id + ".ts")],
  notes:service === "google-places"
    ? "Grace. POST /v1/places:searchText and GET /v1/places/{id} use the fields from packages/concierge/src/providers/places.egress.vibe and providerHttp.ts. Use demo-only and X-Goog-FieldMask."
    : "Adapted from Grace. Synthetic API fixtures only. Supply a local namespace via x-vibestack-namespace."
})), {
  service:"jev",kind:"llm",baseUrlEnv:"TYPESAFE_BASE_URL",port:4328,healthPath:"/__control/state",
  startCommand:"node emulators/providers.ts jev",files:[...providerFiles,fixtureServer,...files("data/decision")],
  notes:"Alpha and Eliza decision fixtures. POST /v1/systemone or the Clef path under /client/v4. Local script only."
}, ...Object.entries(slopServices).map(([service,baseUrlEnv],index) => ({
  service,kind:service.startsWith("github") ? "http" : "llm",baseUrlEnv,port:4330 + index,
  healthPath:"/__control/state",files:slopFiles,startCommand:"node emulators/slop/serve.mjs --service " + service,
  notes:"Synthetic SlopDotCash fixtures. POST /__control/seed for GitHub or /__control/reply for provider responses. Use a fresh x-vibestack-namespace."
})), ...Object.entries(dataServices).map(([service,[kind,baseUrlEnv,notes]],index) => ({
  service,kind,baseUrlEnv,port:4334 + index,healthPath:"/__control/state",files:dataFiles,
  startCommand:"node emulators/providers.ts " + service,notes
})), ...gtm.map(([service,baseUrlEnv,port]) => ({
  service,kind:"http",baseUrlEnv,port,healthPath:"/health",files:gtmFiles,
  startCommand:"node emulators/gtm/service.ts " + service,
  notes:"AutoGTM loopback simulation. Start with pnpm gtm:provider " + service + ". Restart to clear state."
}))].map(entry => ({...entry, provider:"vibestack-custom", status:"unverified", contractHash:computeContractHash(root,entry.files)}))
const file = new URL("./manifest.json", import.meta.url)
const output = JSON.stringify({version:1,entries}, null, 2) + "\n"
if (process.argv.includes("--check")) {
  if (readFileSync(file,"utf8") !== output) throw new Error("Refresh emulator hashes with pnpm manifest.")
} else writeFileSync(file,output)
