import { readFileSync } from "node:fs"
import { baseUrlAliases, baseUrlNames, baseUrlPaths } from "../emulators/environment.ts"
import { apiRoutes } from "./bridge.ts"
import { documentPage, esc } from "./page.ts"

type Project = { id: string, repo: string, revision: string }
type Reference = { key: string, kind: string, provider: string, lifecycle: string, baseUrlEnv?: string, files: string[] }
type Service = { service: string, kind: string, startCommand: string, baseUrlEnv: string, port: number, healthPath: string }
function read<T>(name: string): T {
  return JSON.parse(readFileSync(new URL("../emulators/" + name + ".json", import.meta.url), "utf8"))
}

export const upstream = {
  projects: read<Project[]>("projects"), entries: read<Reference[]>("upstream"),
  sources: read<Record<string,string>>("sources")
}
const services = read<{entries: Service[]}>("manifest").entries.filter(s => s.service !== "websites")
const ownerServices = [{
  key:"slopdotcash/slopbot",repo:"SlopDotCash/slopdotcash",port:19105,healthPath:"/__control/state",
  startCommand:"node packages/platform/src/testing/emulate/serve.ts --service slopbot --port 19105",
  requires:"Use the SlopDotCash checkout with its dependencies, D1 migrations and built apps/slopbot/dist/slopbot.js. The Worker and bindings belong to that build."
},{
  key:"autogtm/lab",repo:"eliza-research/autogtm",port:47850,healthPath:"/health",
  startCommand:"PORT=47850 node emulators/service.mjs lab",
  requires:"In the AutoGTM checkout run pnpm install --frozen-lockfile and pnpm gen on Node 26. Open /coverage for its fixture directory. Install Chromium for browser QA."
}]
export const serviceCatalog = {
  version:1, services:services.map(({service,kind,baseUrlEnv,port,healthPath,startCommand}) =>
    ({service,kind,baseUrlEnv,port,healthPath,startCommand})),ownerServices,baseUrlAliases,baseUrlPaths
}

// spec/index.md, "Story: Find and select"
export function registry(run: string, query: string, routes = apiRoutes) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  const matches = upstream.entries.filter(entry => {
    const target = [entry.key,entry.kind,entry.baseUrlEnv,entry.provider].join(" ").toLowerCase()
    return terms.every(term => target.includes(term))
  })
  const card = (service: Service) => {
    const gtm = service.startCommand.startsWith("node emulators/gtm/")
    const slop = service.startCommand.startsWith("node emulators/slop/")
    const command = gtm ? "pnpm gtm:provider " : slop ? "pnpm slop:provider " : "pnpm provider "
    const paths = Object.entries(baseUrlPaths[service.service] ?? {})
    const clients = paths.length ? `<details><summary>Client URLs</summary>${paths.map(([name,path]) =>
      `<p><code>${esc(name)}</code><br><code>{origin}${esc(path)}</code></p>`).join("")}</details>` : ""
    return `<tr><th scope="row">${esc(service.service)}</th>
      <td><code>${command}${esc(service.service)}</code>
        <details><summary>Node command</summary><code>${esc(service.startCommand)}</code></details></td>
      <td>${baseUrlNames(service).map(name => `<code>${esc(name)}</code>`).join("<br>")}${clients}</td><td><code>${esc(service.healthPath)}</code></td>
      <td>${gtm ? "Restart the server" : "POST /__control/reset"}</td></tr>`
  }
  function result(project: Project, entry: Reference) {
    return `<details class="service"><summary><strong>${esc(entry.key)}</strong> · ${esc(entry.kind)} · ${entry.files.length} source file(s)</summary>
    <p>${esc(project.repo)} at <code>${project.revision.slice(0,12)}</code> · ${esc(entry.provider)} · ${esc(entry.lifecycle)}</p>
    <code>pnpm upstream ${esc(entry.key)} --github --export "$HOME/${esc(entry.key.replace("/","-"))}"</code>
    <code>pnpm upstream ${esc(entry.key)} --from "$HOME/vibestack-sources" --export "$HOME/${esc(entry.key.replace("/","-"))}"</code>
    <ul>${entry.files.map(file => `<li><code>${esc(file)}</code></li>`).join("")}</ul></details>`
  }
  const groups = upstream.projects.map(project => {
    const entries = matches.filter(e => e.key.startsWith(project.id + "/"))
    return entries.length ? `<section><h3>${esc(project.repo)} · ${entries.length}</h3>${entries.map(e => result(project,e)).join("")}</section>` : ""
  })
  return documentPage("Emulator registry",run,`<main><a href="/?run=${run}">← All websites</a>
    <h1>Emulator registry</h1>
    <h2>Routes shared with a website</h2>
    <p>Sign in to a website and approve its demo challenge. Send requests to this origin with <code>x-vibestack-namespace: ${run}</code> or the same <code>run</code> query. Each route implements the listed subset on the local fixtures. Refresh the website after a write.</p>
    <div class="scroll"><table><thead><tr><th>Site</th><th>Base path</th><th>Operations</th></tr></thead>
    <tbody>${routes.map(r => `<tr><th scope="row"><a href="/sites/${r.id}/?run=${run}">${r.id}</a></th><td><code>${r.base}</code></td><td>${r.methods.map(m => `<code>${esc(m)}</code>`).join("<br>")}</td></tr>`).join("")}</tbody></table></div>
    <p><a href="/api/providers?run=${run}">Provider routes JSON</a></p>
    <h2>Local API servers</h2>
    <p>Use <code>node emulators/providers.ts jev --json</code> for Alpha and Eliza routing fixtures. Keep its environment separate from the chat providers.
    The Jev simulation uses <code>POST /v1/systemone</code> and the test marker <code>jev-key</code>.
    Clef uses the test account <code>acct-1</code> and marker <code>cf-tok</code>.
    Set both printed Cloudflare URLs. Alpha reads the gateway route and Eliza reads the API root.
    The scripted prompts include “Check screen” with an <code>urgent</code> noul question and “Set a 5 minute timer” with a <code>route</code> choice.
    These return fixed answers without calling a model.</p>
    <p>Run <code>node emulators/providers.ts network --json</code> for The Network. Open its printed origin for job searches, event listings, research feeds, venue searches and map tile examples.
    Use the full client URLs from <code>environment</code> for paths such as <code>/ats/greenhouse</code> and <code>/mcp/jobs</code>.
    Only local fixture queries are supported. No applications, registrations or payments are submitted.
    For Google Places choose one provider per client. The Network uses <code>GOOGLE_PLACES_BASE_URL</code> with <code>/google/places/v1</code>.
    In simulation mode its Google and Yelp clients can send the built-in fixture markers. Omit them for direct local queries.
    The separate <code>google-places</code> command serves Grace at its own origin. Keep the two commands’ environment maps separate.
    For Grace, send <code>POST /v1/places:searchText</code> with a JSON <code>textQuery</code> such as <code>plumber</code>.
    Read a result with <code>GET /v1/places/{id}</code>. Use the fixture header <code>X-Goog-Api-Key: demo-only</code>
    and <code>X-Goog-FieldMask: places.id</code> on search or <code>X-Goog-FieldMask: id,displayName,rating</code> on details.</p>
    <p>Each command starts a server on an available local port and prints its URL. Set the listed variables in your test app to this URL.
    For <code>pnpm provider</code> commands, append <code>--json</code> to print a machine-readable <code>environment</code> map.
    For example, <code>node emulators/providers.ts google-places --json</code> includes both <code>GOOGLE_PLACES_BASE_URL</code> and Grace’s <code>GOOGLE_PLACES_API_URL</code>. Use synthetic test values only.
    Use <code>x-vibestack-namespace</code> with the resettable providers. Start a separate AutoGTM process per isolated run.
    The full archive bundles the AutoGTM runtime. The smaller website archive omits those ten providers. This list shows the services installed here.
    Each provider has its own state.
    For the same data as your browser, use <code>/api/{site}/state?run=${run}</code> and the website actions endpoint.</p>
    <div class="scroll"><table><thead><tr><th>Service</th><th>Start</th><th>App variable</th><th>Inspect</th><th>Reset</th></tr></thead>
    <tbody>${services.map(card).join("")}</tbody></table></div>
    <p><a href="/api/emulators">Local launch commands as JSON</a>. For GitHub, seed synthetic repositories with <code>POST /__control/seed</code>.
    For Orbio and Surplus Intelligence, queue scripted responses with <code>POST /__control/reply</code>. Inspect <code>GET /__control/calls</code> or run <code>pnpm slop:test</code> in the checkout for full examples.</p>
    <h2>Services that need their application</h2>
    ${ownerServices.map(svc => `<article><h3>${esc(svc.key)}</h3><p>${esc(svc.requires)}</p><code>${esc(svc.startCommand)}</code>
      <p>Check <code>http://127.0.0.1:${svc.port}${svc.healthPath}</code> and stop with Control-C.</p></article>`).join("")}
    <h2>Source index</h2>
    <p>These entries point to the original projects. Exporting requires repository access through GitHub CLI, or omit <code>--github</code> to use a sibling checkout. Exports verify Git object IDs and never execute the source. Some modules depend on the original application.</p>
    <details><summary>Save verified sources for offline use</summary>
    <p>Use an existing private parent directory and a new destination. Keep the files outside version control, public directories and downloads. Only share them with authorized readers.</p>
    <code>pnpm upstream --pack "$HOME/vibestack-sources"</code>
    <p>Add <code>--project grace</code> for a single project. Add <code>--directory PATH</code> to locate the parent of sibling checkouts, or <code>--github</code> to read the pinned blobs using your GitHub CLI permissions.</p>
    <p>Each project keeps its original file paths. The private directory includes <code>inventory.json</code> with revisions, service mappings, Git object IDs, lengths and SHA-256 hashes.</p>
    <code>pnpm upstream --from "$HOME/vibestack-sources" --verify</code>
    <p>Each service below shows both a GitHub export and an offline export. Choose one. Offline export checks every file against this build’s pinned index before writing to a new directory.</p></details>
    <form action="/registry" role="search" class="inline"><input type="hidden" name="run" value="${run}">
    <label>Project, service or variable <input type="search" name="q" maxlength="100" value="${esc(query)}"></label>
    <button>Filter sources</button><a href="/registry?run=${run}">Clear</a> <a href="/api/upstream">Index JSON</a></form>
    <p role="status">${matches.length} of ${upstream.entries.length} entries</p>${groups.join("")}</main>`,"registry")
}
