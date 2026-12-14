import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

const read = path => readFileSync(new URL("../emulators/"+path,import.meta.url))
const control = "/__control/"
const routes = {jev:"/v1/systemone",clef:"/client/v4/accounts/acct-1/ai/run/@cf/cloudflare/clef-2"}
const alphaImage = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const elizaImage = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="

export async function verifyDecisions(origin) {
  const source = JSON.parse(read("data/decision/source.json"))
  const projects = JSON.parse(read("projects.json"))
  const known = JSON.parse(read("sources.json"))
  for (const {id,repository,revision,license,files} of source.sources) {
    const pin = projects.find(project=>project.id===id)
    assert.equal(pin.revision,revision)
    assert.equal(pin.repo,repository)
    assert.equal(license,"MIT")
    for (const file of files) {
      const hash = known[id+"/"+file.path]
      if (hash) assert.equal(file.gitBlob,hash)
      if (file.path==="LICENSE") assert.equal(
        createHash("sha256").update(read("data/decision/LICENSE."+id)).digest("hex"),file.sha256)
    }
  }
  const api = async (path,body,headers = {},status = 200) => {
    const response = await fetch(origin+path,{
      method:body ? "POST" : "GET",redirect:"error",
      headers:{"x-vibestack-namespace":"decisions","content-type":"application/json",...headers},
      body:body ? JSON.stringify(body) : undefined
    })
    assert.equal(response.status,status,path)
    return response.json()
  }
  const system = {authorization:"Bearer jev-key"}
  const cloud = {authorization:"Bearer cf-tok"}
  const timer = {
    model:"clef-2",state:{prompt:"Set a 5 minute timer"},
    questions:{route:{type:"choice",instructions:"Route?",criteria:{tools:"Run tools",chat:"Reply directly"}}},
    images:[{content_type:"image/png",base64:alphaImage}]
  }
  const screen = {model:"jev-latest",state:{prompt:"Check screen"},questions:{urgent:{type:"noul",instructions:"Urgent?"}}}
  const selected = await api(routes.clef,timer,cloud)
  assert.equal(selected.success,true)
  assert.equal(selected.result.answers.route.choice,"tools")
  assert.equal(selected.result.usage.input_tokens,420)
  await api(control+"fault",{path:routes.jev,status:429,method:"POST",remaining:1})
  await api(routes.jev,screen,system,429)
  const result = await api(routes.jev,screen,system)
  assert.equal(result.answers.urgent.noul,0.91)
  assert.equal(result.usage.input_tokens,310)
  const beta = {...system,"typesafe-danger-zone-images":"true"}
  const withImage = {...screen,state:{...screen.state,imageAssetRefs:["img_1"]},assets:{img_1:"data:image/png;base64,"+alphaImage}}
  assert.deepEqual(await api(routes.jev,withImage,beta),result)
  assert.deepEqual(await api(routes.jev,{...screen,assets:{img_1:{type:"image",format:"png",data_base64:elizaImage}}},beta),result)
  const ticket = {model:"jev-2",state:{text:"Route this ticket."},questions:{
    should_reply:{type:"noul",instructions:"Reply?"},route:{type:"choice",instructions:"Pick",criteria:{reply:"Reply",ignore:"Ignore",escalate:"Escalate"}},
    urgency:{type:"score",instructions:"Urgency",criteria:["low urgency","medium urgency","high urgency"]}}}
  const routed = await api(routes.jev,ticket,{...system,"typesafe-danger-zone-long-context":"true"})
  assert.equal(routed.answers.should_reply.noul,0.88)
  assert.equal(routed.answers.route.choice,"reply")
  assert.equal(routed.answers.urgency.score,2)
  assert.deepEqual(routed.usage,{input_tokens:120,output_tokens:18})
  for (const model of ["clef-2","clef-flash","clef-omni"]) {
    const value = {...ticket,model,state:{room:"general",message:"Hey agent, check this screenshot."},
      images:[{content_type:"image/png",base64:"iVBORw0KGgo="},{content_type:"image/png",base64:elizaImage}]}
    const response = await api(routes.clef.replace("clef-2",model),value,cloud)
    assert.deepEqual(response.result,{...routed,model})
    assert.deepEqual(response.errors,[])
    assert.deepEqual(response.messages,[])
  }
  await api(routes.jev,screen,{authorization:"Bearer wrong"},401)
  await api(routes.jev,screen,cloud,401)
  await api(routes.clef,timer,system,401)
  await api(routes.jev,withImage,system,400)
  await api(routes.jev,{...screen,assets:{img_1:"data:image/png;base64,invalid"}},beta,400)
  await api(routes.clef,{...timer,images:[{content_type:"image/png",base64:"unknown"}]},cloud,400)
  await api(routes.clef,{...timer,model:"clef-flash"},cloud,400)
  await api(routes.jev,{...screen,state:{prompt:"Unsupported"}},system,422)
  await api(routes.jev,screen,{...system,origin:"https://outside.invalid"},403)
  await api(routes.jev+"?key=invalid",screen,system,403)
  await api(routes.jev,undefined,system,405)
  await api("/unknown",screen,system,404)
  assert.equal((await api(control+"state")).state.accepted,8)
  assert.equal((await api(control+"state",undefined,{"x-vibestack-namespace":"other"})).state.accepted,0)
  const history = await api(control+"requests")
  assert.ok(history.requests.every(event=>!Object.keys(event.headers).length && !Object.keys(event.query).length && !Object.hasOwn(event,"body")))
  assert.doesNotMatch(JSON.stringify(history),/Route this ticket|screen|jev-key|cf-tok|image\/png/)
  await api(control+"reset",{})
  assert.equal((await api(control+"state")).state.accepted,0)
  assert.deepEqual((await api(control+"requests")).requests,[])
}

if (import.meta.main) {
  const {startProvider} = await import("../emulators/providers.ts")
  const provider = await startProvider("jev")
  try {
    await verifyDecisions(provider.origin)
    process.stdout.write("Verified Alpha and Eliza decision fixtures, envelopes, refusals and one-shot fault recovery\n")
  } finally { await provider.stop() }
}
