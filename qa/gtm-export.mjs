import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { tmpdir } from "node:os"
import { posix, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"
import ts from "typescript"
import { bareImports, compileVibe, declarations, href, resolveImport, rewrite, stripTypes, vendor, vendorFile } from "./compile.mjs"

const root = resolve(import.meta.dirname, "..")
const git = (...args) => execFileSync("git",args,{ cwd: root, maxBuffer: 16 * 1024 * 1024 })
const sha = data => createHash("sha256").update(data).digest("hex")
const version = name => JSON.parse(readFileSync(resolve(root,"node_modules",name,"package.json"),"utf8")).version
const tree = git("rev-parse","HEAD:emulators/gtm").toString().trim()
const files = {}
const hashes = {}
function include(path,content) {
  if (Object.hasOwn(files,path)) throw new Error("Duplicate GTM export path " + path)
  files[path] = content.toString("base64")
  hashes[path] = sha(content)
}
const dirty = git("status","--porcelain","--","emulators/gtm","emulators/world","spec").toString()
if (dirty) throw new Error("Commit emulators/gtm, emulators/world and spec before exporting them\n" + dirty)
const paths = []
for (const line of git("ls-tree","-rz",tree).toString().split("\0").filter(Boolean)) {
  const [,,path] = /^100644 blob ([0-9a-f]+)\t(.+)$/.exec(line) ?? []
  if (!path || !/^(?:service\.(?:vibe|host\.ts)|(?:api|web|fixtures)\/(?:[\w-]+\/)*[\w.-]+)$/.test(path) ||
      path.includes("..") || path.includes("/.")) throw new Error("Unexpected GTM export path " + line)
  paths.push(path)
}
const stubs = new Map()
for (const path of paths) {
  const shared = /^api\/[\w.-]+\.(?:vibe|ts)$/.test(path) &&
    /^export \* from "\.\.\/\.\.\/services\/([\w.-]+\.(?:vibe|ts))";\n$/.exec(git("show","HEAD:emulators/gtm/" + path).toString())?.[1]
  if (!shared) continue
  if (posix.basename(path) !== shared) throw new Error("GTM export " + path + " re-exports a different module " + shared)
  stubs.set("emulators/services/" + shared,"emulators/gtm/" + path)
}
const stubbed = new Set(stubs.values())
const base = path => path.replace(/\.(?:vibe|ts|js|mjs)$/,"")
const moved = new Map([...stubs].map(([source,stub]) => [base(source),stub]))
function target(source) {
  const path = base(moved.get(base(source)) ?? source)
  if (path.startsWith("emulators/data/fixture-server.") || path === "emulators/data/fixture-server") return "api/" + posix.basename(path) + ".mjs"
  if (path.startsWith("emulators/gtm/")) return path.slice("emulators/gtm/".length) + ".mjs"
  if (path.startsWith("emulators/")) return path.slice("emulators/".length) + ".mjs"
  if (path.startsWith("gen/")) return path + ".mjs"
  throw new Error("GTM export imports " + source + " outside emulators and gen")
}
const modules = new Map()
const relativeScripts = (source,code) => ts.preProcessFile(code,true,true).importedFiles.map(({ fileName }) => fileName)
  .filter(id => id.startsWith(".")).map(id => unstub(resolveImport(root,source,id))).filter(path => path.endsWith(".ts"))
const unstub = path => [...stubs].find(([,stub]) => stub === path)?.[0] ?? path
for (const [source,{ code }] of compileVibe(root,paths.filter(path => path.endsWith(".vibe")).map(path => unstub("emulators/gtm/" + path)))) {
  if (stubbed.has(source)) continue
  assert.doesNotMatch(code,/\bexport\s+default\b|\bas\s+default\b/,source)
  modules.set(source,code)
}
const scripts = paths.filter(path => path.endsWith(".ts")).map(path => unstub("emulators/gtm/" + path))
for (const [source,code] of modules) scripts.push(...relativeScripts(source,code))
while (scripts.length) {
  const path = scripts.pop()
  if (modules.has(path)) continue
  const code = stripTypes(readFileSync(resolve(root,path),"utf8"))
  modules.set(path,code)
  scripts.push(...relativeScripts(path,code))
}
const outside = [...modules.keys()].filter(path => !path.startsWith("gen/"))
const uncommitted = git("status","--porcelain","--",...outside).toString()
if (uncommitted) throw new Error("Commit the modules GTM imports before exporting them\n" + uncommitted)
assert.equal(new Set([...modules.keys()].map(target)).size,modules.size)
const types = declarations(root,[...modules.keys()])
const known = new Set([...modules.keys(),...stubbed].map(base))
const runtime = [...new Set([...modules.values()].flatMap(bareImports))].filter(id => /^(?:effect|vibelang-runtime)(?:\/|$)/.test(id)).sort()
const vendored = mkdtempSync(resolve(tmpdir(),"gtm-runtime-"))
try {
  for (const path of await vendor(runtime,vendored)) include("runtime/" + path,readFileSync(resolve(vendored,path)))
} finally {
  rmSync(vendored,{recursive:true,force:true})
}
function local(source,id) {
  if (runtime.includes(id)) return href(target(source),"runtime/" + vendorFile(id) + ".mjs")
  if (!id.startsWith(".")) return id
  const file = posix.join(posix.dirname(source),id)
  if (!known.has(base(file))) throw new Error("GTM export " + source + " imports unknown module " + id)
  return href(target(source),target(file))
}
const clientPaths = new Set(["apollo-identity","boards-feed","mail-address","pins-content","shared","social-ids","threads-text"].map(name => "api/" + name + ".mjs"))
const clientPath = path => path.replace(/\.mjs$/,".client.mjs")
function clientImport(source,id) {
  if (id === "effect" || id === "effect/Effect") return id
  const linked = local(source,id)
  const path = posix.join(posix.dirname(target(source)),linked)
  return clientPaths.has(path) ? clientPath(linked) : linked
}
const shims = []
for (const [source,code] of modules) {
  const path = target(source)
  include(path,Buffer.from(rewrite(code,id => local(source,id))))
  include(path.replace(/\.mjs$/,".d.mts"),Buffer.from(rewrite(types.get(source),id => id.startsWith(".") ? local(source,id) : id)))
  if (clientPaths.has(path)) {
    const peer = clientPath(path)
    include(peer,Buffer.from(rewrite(code,id => clientImport(source,id))))
    include(peer.replace(/\.mjs$/,".d.mts"),Buffer.from(rewrite(types.get(source),id => id.startsWith(".") ? clientImport(source,id) : id)))
  }
  if (!source.endsWith(".vibe")) continue
  shims.push(path.replace(/\.mjs$/,".ts"))
  include(shims.at(-1),Buffer.from('export * from "./' + posix.basename(path) + '"\n'))
}
for (const path of paths) if (!/\.(?:vibe|ts)$/.test(path)) include(path,git("show","HEAD:emulators/gtm/" + path))
for (const file of ["service.ts","service.mjs","service.d.mts","web/lab.css","api/apollo-emulator.ts","fixtures/traffic.json"]) {
  if (!hashes[file]) throw new Error("Missing GTM asset " + file)
}
for (const [path,encoded] of Object.entries(files)) {
  if (!path.endsWith(".mjs")) continue
  const imports = bareImports(Buffer.from(encoded,"base64").toString()).filter(id => /^(?:effect|vibelang-runtime)(?:\/|$)/.test(id))
  if (path.endsWith(".client.mjs")) {
    assert.ok(imports.includes("effect") && imports.every(id => id === "effect" || id === "effect/Effect"),path)
  } else assert.deepEqual(imports,[],path)
}
const shipped = Object.keys(files).filter(path => /\.(?:mjs|d\.mts)$/.test(path))
  .flatMap(path => bareImports(Buffer.from(files[path],"base64").toString()))
const packages = [...new Set(shipped.filter(id => !isBuiltin(id)).map(id => id.split("/").slice(0,id.startsWith("@") ? 2 : 1).join("/")))].sort()
assert.deepEqual(packages.filter(name => /^vibelang/.test(name)),[])
const archive = gzipSync(JSON.stringify(files),{level:9})
const lock = {
  version:1, repository:"lalalune/vibestack-emulators", directory:"emulators/gtm",
  revision:git("rev-parse","HEAD").toString().trim(), tree,
  dependencies:Object.fromEntries(packages.map(name => [name,version(name)])),
  vendored:{effect:version("effect"),"vibelang-runtime":version("vibelang-runtime")},
  sha256:sha(archive), files:hashes
}
const out = resolve(root,"dist")
mkdirSync(out,{recursive:true})
const scratch = mkdtempSync(resolve(out,"gtm-smoke-"))
const surface = {
  "service.ts":["gtmHealthPath","gtmServiceNames","startGtmService","startGtmSuite"],
  "api/fixture-server.ts":["listenFixture","createLocalFixtureServer"],
  "api/apollo-query.ts":["apolloApiKey","apolloFilters","searchQuery"],
  "api/boards-feed.ts":["decodeFeed","posting"],
  "api/mail-emulator.ts":["emulatorConnection","startMailEmulator"],
  "api/social-fixtures.ts":["linkedinExample","pinsExample","reelExample","socialExamples","threadsExample","xVideoExample"]
}
const smoke = `
import assert from "node:assert/strict"
const [dir,shims] = JSON.parse(process.argv.at(-1))
const names = {}
for (const shim of shims) {
  const entry = await import(new URL(shim,dir).href)
  const compiled = await import(new URL(shim.replace(/\\.ts$/,".mjs"),dir).href)
  assert.deepEqual(Object.keys(entry),Object.keys(compiled),shim)
  for (const name of Object.keys(entry)) assert.equal(entry[name],compiled[name],shim + " " + name)
  names[shim] = Object.keys(entry)
}
const { Schema } = await import("effect")
const peer = name => import(new URL("api/" + name + ".client.mjs",dir).href)
const { numberId } = await peer("social-ids")
const { copy } = await peer("threads-text")
const { personIdSchema, domainSchema } = await peer("apollo-identity")
const { messageId } = await peer("mail-address")
const { posting } = await peer("boards-feed")
const { parse } = await peer("shared")
const { account, PinContentError } = await peer("pins-content")
assert.equal(PinContentError,(await import(new URL("api/pins-content.mjs",dir).href)).PinContentError)
assert.equal(account.accountId,numberId)
const fields = Schema.Struct({ numberId, copy, personIdSchema, domainSchema, messageId, posting, ...account })
const valid = { numberId:"105", copy:"hello", personIdSchema:"sample-id", domainSchema:"example.test", messageId:"<sample@example.test>",
  posting:{title:"Designer"}, channel:"pinterest", accountId:"105" }
assert.deepEqual(parse(fields,valid),valid)
assert.deepEqual(Schema.decodeUnknownSync(fields)(valid),valid)
for (const [key,value] of Object.entries({ numberId:"0", copy:"", personIdSchema:"/", domainSchema:"-", messageId:"invalid", posting:{title:0}, accountId:"01" })) {
  assert.equal(Schema.is(fields)({ ...valid, [key]:value }),false,key)
  assert.throws(() => parse(fields,{ ...valid, [key]:value }))
}
assert.throws(() => parse(fields,{ ...valid, unreviewed:true }))
const {gtmHealthPath,gtmServiceNames,startGtmService,startGtmSuite} = await import(new URL("service.ts",dir).href)
for (const name of gtmServiceNames) {
  const service = await startGtmService(name)
  try {
    const response = await fetch(service.origin + gtmHealthPath(name),{redirect:"error"})
    if (!response.ok) throw new Error("Unhealthy exported GTM service " + name)
    await response.arrayBuffer()
  } finally {
    await service.close()
  }
}
const suite = await startGtmSuite()
try {
  assert.equal(new Set(Object.values(suite.endpoints)).size,Object.keys(suite.endpoints).length)
  assert.equal(suite.world.market,suite.mail.market)
  assert.equal(typeof suite.mail.seedSentDraft,"function")
  assert.equal(typeof suite.mail.seedReply,"function")
  const response = await fetch(suite.endpoints.mail + "/health",{redirect:"error"})
  assert.equal((await response.json()).service,"mail")
} finally {
  await suite.close()
}
process.stdout.write(JSON.stringify(names))
`
try {
  for (const [path,encoded] of Object.entries(files)) {
    const file = resolve(scratch,path)
    mkdirSync(resolve(file,".."),{recursive:true})
    writeFileSync(file,Buffer.from(encoded,"base64"))
  }
  const names = JSON.parse(execFileSync(process.execPath,["--input-type=module","-e",smoke,JSON.stringify([pathToFileURL(scratch + "/").href,shims])],
    { cwd:scratch, encoding:"utf8", stdio:["ignore","pipe","inherit"], maxBuffer:16 * 1024 * 1024 }))
  for (const [shim,expected] of Object.entries(surface)) for (const name of expected) assert.ok(names[shim]?.includes(name),shim + " exports " + name)
  const peerTypes = [...clientPaths].map(path => clientPath(path).replace(/\.mjs$/,".d.mts"))
  const program = ts.createProgram([...shims,...peerTypes].map(path => resolve(scratch,path)),{
    target:ts.ScriptTarget.ES2024, module:ts.ModuleKind.NodeNext, moduleResolution:ts.ModuleResolutionKind.NodeNext,
    strict:true, noEmit:true, allowImportingTsExtensions:true, types:["node"], lib:["lib.es2024.d.ts","lib.dom.d.ts"]
  })
  const errors = ts.getPreEmitDiagnostics(program).filter(diagnostic => !diagnostic.file || diagnostic.file.fileName.startsWith(scratch))
  if (errors.length) throw new Error(ts.formatDiagnostics(errors,{ getCanonicalFileName:name => name, getCurrentDirectory:() => scratch, getNewLine:() => "\n" }))
  const checker = program.getTypeChecker()
  for (const shim of shims) {
    const typed = new Set(checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(resolve(scratch,shim)))).map(symbol => symbol.name))
    for (const name of names[shim]) assert.ok(typed.has(name),shim + " declares " + name)
  }
} finally {
  rmSync(scratch,{recursive:true,force:true})
}
writeFileSync(resolve(out,"gtm.json.gz"),archive)
writeFileSync(resolve(out,"gtm.lock.json"),JSON.stringify(lock,null,2)+"\n")
process.stdout.write("GTM export " + tree + " · " + Object.keys(files).length + " files · " + lock.sha256 + "\n")
