import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { tmpdir } from "node:os"
import { join, posix, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { computeContractHash } from "vibestack/emulate"

const { values:{ full } } = parseArgs({options:{full:{type:"boolean",default:false}}})
const name = full ? "vibestack-emulators" : "vibestack-websites"
const root = resolve(import.meta.dirname, "..")
const out = join(root,"dist")
const manifest = JSON.parse(readFileSync(join(root,"emulators/manifest.json"),"utf8"))
const isGtm = entry => entry.startCommand.startsWith("node emulators/gtm/")
const entries = manifest.entries.filter(entry => full || !isGtm(entry))
const scratch = mkdtempSync(join(realpathSync(tmpdir()),name+"-"))
const stage = join(scratch,"source")
const extracted = join(scratch,"archive")
const generated = ["gen/_machine.ts","gen/index.ts","gen/index.store.ts"]
const runtime = ["server.js","fixtures.js","index.mjs","LICENSE"].map(f => "emulators/vibestack/"+f)
const effect = ["schema.mjs","index.mjs","LICENSE","NOTICE","LICENSE.rolldown","NOTICE.rolldown"].map(f => "emulators/effect/"+f)
const json = (file,value) => writeFileSync(join(stage,file),JSON.stringify(value,null,2)+"\n")

async function bundleSchema() {
  const { rolldown } = await import("rolldown")
  const input = fileURLToPath(import.meta.resolve("effect/Schema"))
  const bundle = await rolldown({input,platform:"node",onwarn(warning){ throw new Error(warning.message) }})
  try {
    const { output } = await bundle.generate({format:"esm",minify:true})
    assert.equal(output.length,1)
    const [chunk] = output
    assert.equal(chunk.type,"chunk")
    assert.deepEqual(chunk.dynamicImports,[])
    for (const id of chunk.imports) assert.ok(isBuiltin(id),"Unbundled import "+id)
    const dir = join(stage,"emulators/effect")
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,"schema.mjs"),chunk.code)
    writeFileSync(join(dir,"index.mjs"),'export * as Schema from "./schema.mjs"\n')
    const licenses = [
      ["effect","LICENSE","LICENSE"],["effect","THIRD_PARTY_NOTICES.md","NOTICE"],
      ["rolldown","LICENSE","LICENSE.rolldown"],["rolldown","THIRD-PARTY-LICENSE","NOTICE.rolldown"]
    ]
    for (const [pkg,source,dest] of licenses)
      cpSync(new URL(source,import.meta.resolve(pkg+"/package.json")),join(dir,dest))
  } finally { await bundle.close() }
}

function copy(path) {
  assert.match(path,/^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/)
  assert.ok(!path.includes(".."))
  const source = join(root,path)
  assert.ok(lstatSync(source).isFile(),path)
  const target = join(stage,path)
  cpSync(source,target)
  if (/^emulators\/(?:grace|gtm|data)\/.*\.ts$/.test(path)) {
    const local = pkg => '"'+posix.relative(posix.dirname(path),"emulators/"+pkg+"/index.mjs")+'"'
    writeFileSync(target,readFileSync(target,"utf8")
      .replaceAll('"vibestack/emulate"',local("vibestack"))
      .replaceAll('from "effect"',"from "+local("effect")))
  }
}

try {
  const files = new Set([
    "qa/request-log.mjs","qa/decisions.mjs",
    ...entries.flatMap(entry => entry.files),...generated,"LICENSE","emulators/catalog.mjs","emulators/grace/LICENSE",
    "qa/evidence.mjs","qa/entry-controls.mjs","qa/fidelity.mjs","qa/consumer.mjs","qa/consumer-browser.mjs","qa/agent.mjs","qa/slop.mjs","qa/portable.mjs","qa/data.mjs","qa/network.mjs",...(full ? ["qa/gtm.mjs"] : [])
  ])
  for (const path of files) copy(path)
  const lib = import.meta.resolve("vibestack/emulate")
  const dir = join(stage,"emulators/vibestack")
  mkdirSync(dir)
  for (const js of ["server.js","fixtures.js"]) cpSync(new URL(js,lib),join(dir,js))
  cpSync(new URL("../../LICENSE",lib),join(dir,"LICENSE"))
  writeFileSync(join(dir,"index.mjs"),'export * from "./server.js"\nexport * from "./fixtures.js"\n')
  if (full) await bundleSchema()
  for (const entry of entries) {
    if (isGtm(entry)) entry.files.push(...effect,...runtime)
    else if (entry.service === "websites") entry.files.push(...generated)
    else if (entry.files.includes("emulators/providers.ts")) entry.files.push(...runtime)
    entry.contractHash = computeContractHash(stage,entry.files)
  }
  json("emulators/manifest.json",{...manifest,entries})
  json("package.json",{
    name,private:true,type:"module",engines:{node:">=26"},
    devDependencies:{"puppeteer-core":JSON.parse(readFileSync(join(root,"package.json"),"utf8")).devDependencies["puppeteer-core"]},
    scripts:{
      start:"node src/cli.ts",test:"node qa/portable.mjs","data:test":"node qa/data.mjs",provider:"node emulators/providers.ts",
      twins:"node qa/consumer.mjs",evidence:"node qa/evidence.mjs",fidelity:"node qa/fidelity.mjs",upstream:"node emulators/catalog.mjs",
      "slop:provider":"node emulators/slop/serve.mjs --service","slop:test":"node qa/slop.mjs",
      ...(full ? {"gtm:provider":"node emulators/gtm/service.ts","gtm:test":"node qa/gtm.mjs"} : {})
    }
  })
  const archive = name+".tar.gz"
  const packed = join(scratch,archive)
  execFileSync("tar",[...(process.platform === "darwin" ? ["--no-xattrs"] : []),"-czf",packed,"-C",stage,"."],{env:{...process.env,COPYFILE_DISABLE:"1"}})
  mkdirSync(extracted)
  execFileSync("tar",["-xzf",packed,"-C",extracted])
  execFileSync(process.execPath,["--permission","--allow-net","--allow-fs-read="+extracted,"qa/portable.mjs"],
    {cwd:extracted,env:{SystemRoot:process.env.SystemRoot},stdio:"inherit"})
  const digest = createHash("sha256").update(readFileSync(packed)).digest("hex")
  mkdirSync(out,{recursive:true})
  cpSync(packed,join(out,archive))
  writeFileSync(join(out,archive+".sha256"),digest+"  "+archive+"\n")
  process.stdout.write(join(out,archive)+"\n"+digest+"\n")
} finally {
  rmSync(scratch,{force:true,recursive:true})
}
