import { asRecord, createCannedMatcher, sendJson, UnmatchedCannedRequestError } from "vibestack/emulate"
import { createFixtureServer } from "../fixture-server.ts"

const jev = "/v1/systemone"
const clef = "/client/v4/accounts/acct-1/ai/run/@cf/cloudflare/"
const images = new Set([
  "iVBORw0KGgo=",
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
])

const SAMPLE_ANSWERS = {
  should_reply: { type: "noul", noul: 0.88 },
  route: {
    type: "choice",
    choice: "reply",
    probabilities: { reply: 0.9, ignore: 0.05, escalate: 0.05 },
    confidence: 0.87,
  },
  urgency: {
    type: "score",
    score: 2,
    legend: { "0": "low urgency", "1": "medium urgency", "2": "high urgency" },
    probabilities: { "0": 0.05, "1": 0.15, "2": 0.8 },
    confidence: 0.81,
  },
}

const SAMPLE_USAGE = {
  input_tokens: 120,
  output_tokens: 18,
}

function imageFixture(value:unknown) {
  const image = asRecord(value)
  return image?.content_type === "image/png" && typeof image.base64 === "string" && images.has(image.base64)
}

function validImages(isJev:boolean, body:Record<string,unknown>, beta:string|undefined) {
  if (!isJev) return body.assets === undefined && beta === undefined && (body.images === undefined ||
    (Array.isArray(body.images) && body.images.length >= 1 && body.images.length <= 2 && body.images.every(imageFixture)))
  if (body.images !== undefined) return false
  if (body.assets === undefined) return beta === undefined
  const assets = asRecord(body.assets)
  if (beta !== "true" || !assets || Object.keys(assets).length !== 1) return false
  const [item] = Object.values(assets)
  if (typeof item === "string") return item.startsWith("data:image/png;base64,") && images.has(item.slice(22))
  const image = asRecord(item)
  return image?.type === "image" && image.format === "png" && typeof image.data_base64 === "string" && images.has(image.data_base64)
}

function fixture(state: Record<string,unknown>, questions:Record<string,unknown>) {
  if (Object.keys(questions).length === 3 && asRecord(questions.should_reply)?.type === "noul" &&
      asRecord(questions.route)?.type === "choice" && asRecord(questions.urgency)?.type === "score" &&
      (state.text === "Route this ticket." || state.message === "Hey agent, check this screenshot.")) {
    return { answers:SAMPLE_ANSWERS,usage:SAMPLE_USAGE }
  }
  if (Object.keys(questions).length !== 1) return undefined
  const answers = createCannedMatcher<{ prompt: unknown; questions: Record<string, unknown> }, Record<string, unknown>>({
    name: "Alpha routing decisions",
    strict: true,
    rules: [
      {
        match: ({ prompt, questions }) => prompt === "Set a 5 minute timer" && asRecord(questions.route)?.type === "choice",
        respond: {
          answers: { route: { type: "choice", choice: "tools", probabilities: { tools: 0.94, chat: 0.06 }, confidence: 0.94 } },
          usage: { input_tokens: 420, output_tokens: 0 },
        },
      },
      {
        match: ({ prompt, questions }) => prompt === "Check screen" && asRecord(questions.urgent)?.type === "noul",
        respond: {
          answers: { urgent: { type: "noul", noul: 0.91 } },
          usage: { input_tokens: 310, output_tokens: 0 },
        },
      },
    ],
  });
  try {
    return answers.match({prompt:state.prompt,questions})
  } catch (error) {
    if (error instanceof UnmatchedCannedRequestError) return undefined
    throw error
  }
}

export function createDecisionServer({port}:{port:number}) {
  return createFixtureServer({
    options:{host:"127.0.0.1",port,maxBodyBytes:16384},
    createInitial:()=>({accepted:0}),
    onRequest(req,res,ctx) {
      const {pathname,method,headers} = req
      const host = "127.0.0.1:"+res.socket?.localPort
      if (headers.host !== host || (headers.origin !== undefined && headers.origin !== "http://"+host) ||
          headers["sec-fetch-site"] === "cross-site" || headers.cookie !== undefined || req.url.search ||
          ["x-api-key","x-goog-api-key","proxy-authorization"].some(name => headers[name] !== undefined))
        return sendJson(res,403,{error:"Local fixtures only"})
      if (pathname === "/health" && method === "GET") return sendJson(res,200,{ok:true,service:"jev"})
      const isJev = pathname === jev
      const selector = pathname.slice(clef.length)
      if (!isJev && !(pathname.startsWith(clef) && /^clef-(?:2|flash|omni)$/.test(selector)))
        return sendJson(res,404,{error:"unknown endpoint"})
      if (method !== "POST") return sendJson(res,405,{error:"expected POST"})
      if (headers.authorization !== (isJev ? "Bearer jev-key" : "Bearer cf-tok"))
        return sendJson(res,401,{error:"Use the simulation marker"})
      const body = asRecord(req.body)
      const state = asRecord(body?.state)
      const questions = asRecord(body?.questions)
      const model = body?.model
      if (headers["content-type"] !== "application/json" || !body || !state || !questions || typeof model !== "string" ||
          (isJev ? !/^jev-(?:2|latest)$/.test(model) : model !== selector) ||
          !validImages(isJev,body,headers["typesafe-danger-zone-images"]))
        return sendJson(res,400,{error:"invalid decision request"})
      const answer = fixture(state,questions)
      if (!answer) return sendJson(res,422,{error:"No matching decision fixture"})
      const result = {model,...answer}
      ctx.getState().accepted += 1
      sendJson(res,200,isJev ? result : {success:true,result,errors:[],messages:[]})
    }
  })
}
