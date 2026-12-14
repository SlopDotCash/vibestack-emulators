import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"

const root = resolve(import.meta.dirname, "..")
const git = (...args) => execFileSync("git",args,{ cwd: root, maxBuffer: 16 * 1024 * 1024 })
const sha = data => createHash("sha256").update(data).digest("hex")
const tree = git("rev-parse","HEAD:emulators/gtm").toString().trim()
const files = {}
const hashes = {}
function include(path,content) {
  if (Object.hasOwn(files,path)) throw new Error("Duplicate GTM export path " + path)
  files[path] = content.toString("base64")
  hashes[path] = sha(content)
}
include("api/fixture-server.ts",git("show","HEAD:emulators/data/fixture-server.ts"))
for (const line of git("ls-tree","-rz",tree).toString().split("\0").filter(Boolean)) {
  const [,blob,path] = /^100644 blob ([0-9a-f]+)\t(.+)$/.exec(line) ?? []
  if (!path || !/^(?:service\.ts|(?:api|web|fixtures)\/(?:[\w-]+\/)*[\w.-]+)$/.test(path) ||
      path.includes("..") || path.includes("/.")) throw new Error("Unexpected GTM export path " + line)
  const source = git("cat-file","blob",blob)
  const server = path.startsWith("api/") ? "./fixture-server.ts" : "../api/fixture-server.ts"
  include(path, path.endsWith(".ts") ? Buffer.from(source.toString("utf8").replaceAll(
    '"../../data/fixture-server.ts"', '"' + server + '"')) : source)
}
for (const file of ["service.ts","web/lab.css","api/apollo-emulator.ts","fixtures/traffic.json"]) {
  if (!hashes[file]) throw new Error("Missing GTM asset " + file)
}
const archive = gzipSync(JSON.stringify(files),{level:9})
const lock = {
  version:1, repository:"SlopDotCash/vibestack-emulators", directory:"emulators/gtm",
  revision:git("rev-parse","HEAD").toString().trim(), tree, sha256:sha(archive), files:hashes
}
const out = resolve(root,"dist")
mkdirSync(out,{recursive:true})
const scratch = mkdtempSync(resolve(out,"gtm-smoke-"))
try {
  for (const [path,encoded] of Object.entries(files)) {
    const file = resolve(scratch,path)
    mkdirSync(resolve(file,".."),{recursive:true})
    writeFileSync(file,Buffer.from(encoded,"base64"))
  }
  const {gtmServiceNames,startGtmService} = await import(pathToFileURL(resolve(scratch,"service.ts")).href)
  for (const name of gtmServiceNames) {
    const service = await startGtmService(name)
    try {
      const response = await fetch(service.origin + "/health",{redirect:"error"})
      if (!response.ok) throw new Error("Unhealthy exported GTM service " + name)
      await response.arrayBuffer()
    } finally {
      await service.close()
    }
  }
} finally {
  rmSync(scratch,{recursive:true,force:true})
}
writeFileSync(resolve(out,"gtm.json.gz"),archive)
writeFileSync(resolve(out,"gtm.lock.json"),JSON.stringify(lock,null,2)+"\n")
process.stdout.write("GTM export " + tree + " · " + Object.keys(files).length + " files · " + lock.sha256 + "\n")
