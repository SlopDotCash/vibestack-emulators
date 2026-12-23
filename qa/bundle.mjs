import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, posix, resolve } from "node:path"
import { archiveCommand, writeBundle } from "./archive.mjs"
import { parseArgs } from "node:util"
import { computeContractHash } from "vibestack/emulate"
import { bareImports, closure, compileVibe, href, resolveImport, rewrite, vendor, vendorFile } from "./compile.mjs"

const { values:{ full } } = parseArgs({options:{full:{type:"boolean",default:false}}})
const name = full ? "vibestack-emulators" : "vibestack-websites"
const root = resolve(import.meta.dirname, "..")
const out = join(root,"dist")
const manifest = JSON.parse(readFileSync(join(root,"emulators/manifest.json"),"utf8"))
const publicPath = path => path.replace(/\.vibe$/,".ts")
const isGtm = entry => archiveCommand(entry.startCommand).startsWith("node emulators/gtm/")
const entries = manifest.entries.filter(entry => full || (!isGtm(entry) && entry.service !== "thenetwork"))
const scratch = mkdtempSync(join(realpathSync(tmpdir()),name+"-"))
const stage = join(scratch,"source")
const extracted = join(scratch,"archive")
const generated = ["gen/_machine.ts","gen/index.ts","gen/index.effect.vibe"]
const runtime = ["server.js","fixtures.js","index.mjs","LICENSE",...(full ? ["redact.js"] : [])].map(f => "emulators/vibestack/"+f)
const json = (file,value) => writeFileSync(join(stage,file),JSON.stringify(value,null,2)+"\n")

async function launch(cwd,entry) {
  const [command,...args] = entry.startCommand.split(" ")
  assert.equal(command,"node",entry.startCommand)
  const child = spawn(process.execPath,args,{cwd,env:{PORT:"0",SystemRoot:process.env.SystemRoot},stdio:["ignore","pipe","inherit"]})
  try {
    const origin = await new Promise((done,fail) => {
      let text = ""
      child.stdout.on("data",chunk => {
        text += chunk
        const match = /http:\/\/127\.0\.0\.1:\d+/.exec(text)
        if (match) done(match[0])
      })
      child.once("exit",code => fail(new Error(entry.startCommand + " exited " + code + "\n" + text)))
    })
    const response = await fetch(origin + entry.healthPath,{redirect:"error"})
    assert.ok(response.ok,entry.startCommand + " " + response.status)
    await response.arrayBuffer()
  } finally { child.kill() }
}

function check(path) {
  assert.match(path,/^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/)
  assert.ok(!path.includes(".."))
  assert.ok(lstatSync(join(root,path)).isFile(),path)
}

try {
  const {devDependencies,scripts} = JSON.parse(readFileSync(join(root,"package.json"),"utf8"))
  const journeys = closure(root,scripts["test:browser"].split(" ").filter(path => path.startsWith("test/")))
  const files = new Set([
    ...journeys,
    "qa/close-browser.ts","qa/device.mjs","qa/android.mjs","qa/frame.mjs","qa/embedded.mjs","qa/request-log.mjs","qa/examples.mjs","qa/decisions.mjs","qa/slack.mjs",
    ...closure(root,["emulators/providers.vibe",...(full ? JSON.parse(readFileSync(join(root,"qa/gtm-kit.json"),"utf8")).files.filter(path => path.startsWith("emulators/gtm/")) : [])]),...entries.flatMap(entry => entry.files),...generated,"LICENSE","emulators/catalog.mjs",
    "qa/browser-report.mjs","qa/touch.mjs","qa/touch-report.mjs","research/touch.json","qa/report-ui.mjs","qa/fidelity-report.mjs","qa/profile-dom.mjs","research/x-profile-dom.json","qa/evidence.mjs","qa/entry-controls.mjs","qa/fidelity.mjs","qa/gallery.mjs","qa/consumer.mjs","qa/consumer-browser.mjs","qa/agent.mjs","qa/practice.mjs","qa/practice-actions.mjs","qa/practice-walkthrough.mjs","qa/platform.mjs","qa/portable.mjs","qa/data.mjs","qa/discovery.mjs",...(full ? ["qa/gtm.mjs","qa/gtm-kit.json","qa/gtm-market.mjs","qa/gtm-social.mjs","qa/gtm-traffic.mjs"] : [])
  ])
  for (const path of files) check(path)
  const compiled = compileVibe(root,[...files].filter(path => path.endsWith(".vibe")))
  for (const source of compiled.keys()) assert.ok(files.has(source) || !source.endsWith(".vibe"),"Unbundled import " + source)
  const code = new Map([...compiled].map(([path,{code}]) => [publicPath(path),{ from:path, text:code }]))
  for (const path of files) if (/\.(?:ts|mjs)$/.test(path)) code.set(path,{ from:path, text:readFileSync(join(root,path),"utf8") })
  for (const path of files) if (!/\.(?:vibe|ts|mjs)$/.test(path)) cpSync(join(root,path),join(stage,path))
  const vendored = [...new Set([...code.values()].flatMap(({text}) => bareImports(text)))].filter(id => /^(?:effect|vibelang-runtime|@effect\/vitest)(?:\/|$)/.test(id)).sort()
  const effect = (await vendor(vendored,join(stage,"emulators/effect"),{external:["vitest"]})).map(f => "emulators/effect/"+f)
  for (const path of effect) if (path.endsWith(".mjs")) assert.deepEqual(bareImports(readFileSync(join(stage,path),"utf8")).filter(id => id !== "vitest"),[],path)
  const local = (path,from,id) => vendored.includes(id) ? href(path,"emulators/effect/"+vendorFile(id)+".mjs")
    : id === "vibestack/emulate" ? href(path,"emulators/vibestack/index.mjs")
    : id.startsWith(".") ? href(path,publicPath(resolveImport(root,from,id))) : id
  for (const [path,{from,text}] of code) {
    mkdirSync(join(stage,posix.dirname(path)),{recursive:true})
    const portable = text.replace(/^import "vibelang\/register";?\r?\n/m,"")
    assert.ok(!bareImports(portable).includes("vibelang/register"),path)
    writeFileSync(join(stage,path),rewrite(portable,id => local(path,from,id)))
  }
  const lib = import.meta.resolve("vibestack/emulate")
  const dir = join(stage,"emulators/vibestack")
  mkdirSync(dir)
  for (const js of ["server.js","fixtures.js"]) cpSync(new URL(js,lib),join(dir,js))
  cpSync(new URL("../../LICENSE",lib),join(dir,"LICENSE"))
  if (full) cpSync(new URL("../redact.js",lib),join(dir,"redact.js"))
  writeFileSync(join(dir,"index.mjs"),'export * from "./server.js"\nexport * from "./fixtures.js"\n' + (full ? 'export * from "./redact.js"\n' : ""))
  const virtual = [...compiled.keys()].filter(path => !path.endsWith(".vibe"))
  for (const entry of entries) {
    const own = entry.files.includes("spec/index.md") ? [...entry.files,...generated] : entry.files
    const shipped = [...own.map(publicPath),...virtual.filter(path => own.some(file => path.startsWith(file + ".")))]
    const imports = shipped.filter(path => code.has(path)).flatMap(path => bareImports(code.get(path).text))
    entry.files = [...new Set([...shipped,...imports.some(id => vendored.includes(id)) ? effect : [],...imports.includes("vibestack/emulate") ? runtime : []])]
    entry.startCommand = archiveCommand(entry.startCommand)
    entry.contractHash = computeContractHash(stage,entry.files)
  }
  json("emulators/manifest.json",{...manifest,entries})
  json("package.json",{
    name,private:true,type:"module",engines:{node:">=26"},
    devDependencies:{"puppeteer-core":devDependencies["puppeteer-core"],vitest:devDependencies.vitest},
    scripts:{
      ...Object.fromEntries(["test:browser","test:practice","test:embedded","test:android","start","start:device","start:frame"].map(name => [name,archiveCommand(scripts[name])])),
      test:"node qa/portable.mjs","data:test":"node qa/data.mjs",provider:"node emulators/providers.ts",
      twins:"node qa/consumer.mjs",evidence:"node qa/evidence.mjs",fidelity:"node qa/fidelity.mjs",gallery:"node qa/gallery.mjs",upstream:"node emulators/catalog.mjs",
      "platform:provider":"node emulators/platform/serve.mjs --service","platform:test":"node qa/platform.mjs",
      ...(full ? {"thenetwork:provider":"node emulators/thenetwork/cli.ts","gtm:provider":"node emulators/gtm/service.ts","gtm:test":"node qa/gtm.mjs"} : {})
    }
  })
  const archive = name+".tar.gz"
  const packed = join(scratch,archive)
  writeBundle(stage,packed)
  mkdirSync(extracted)
  execFileSync("tar",["-xzf",packed,"-C",extracted])
  execFileSync(process.execPath,["--permission","--allow-net","--allow-fs-read="+extracted,"qa/portable.mjs"],
    {cwd:extracted,env:{SystemRoot:process.env.SystemRoot},stdio:"inherit"})
  const launched = JSON.parse(readFileSync(join(extracted,"emulators/manifest.json"),"utf8")).entries
  for (let at = 0; at < launched.length; at += 8) await Promise.all(launched.slice(at,at + 8).map(entry => launch(extracted,entry)))
  const digest = createHash("sha256").update(readFileSync(packed)).digest("hex")
  mkdirSync(out,{recursive:true})
  cpSync(packed,join(out,archive))
  writeFileSync(join(out,archive+".sha256"),digest+"  "+archive+"\n")
  process.stdout.write(join(out,archive)+"\n"+digest+"\n")
} finally {
  rmSync(scratch,{force:true,recursive:true})
}
