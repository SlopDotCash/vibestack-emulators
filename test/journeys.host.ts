import { spawn } from "node:child_process"
import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign, verify, type KeyObject } from "node:crypto"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { createServer, request, type IncomingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"
import { createInterface } from "node:readline"
import { crc32 } from "node:zlib"

type Encoding = "utf8" | "ascii" | "hex" | "base64" | "base64url" | "latin1"
type Data = string | Uint8Array

/** @throws {never} */
export const fetchUrl = (url: string | URL, init?: RequestInit) => fetch(url, init)
/** @throws {never} */
export const env = (name: string) => process.env[name]
export const readFile = (url: URL) => readFileSync(url, "utf8")

/** @throws {never} */
export const toBytes = (text: string, encoding: Encoding = "utf8") => new Uint8Array(Buffer.from(text, encoding))
/** @throws {never} */
export const toText = (data: Data, encoding: Encoding = "utf8") => Buffer.from(data).toString(encoding)
/** @throws {never} */
export const blob = (parts: BlobPart[], options?: BlobPropertyBag) => new Blob(parts, options)
/** @throws {never} */
export function formData(fields: [string, string | Blob, string?][]) {
  const data = new FormData()
  for (const [name, value, file] of fields) {
    if (file === undefined) data.append(name, value)
    else data.append(name, value as Blob, file)
  }
  return data
}

/** @throws {never} */
export const digest = (algorithm: string, data: Data, encoding: "hex" | "base64" | "base64url" = "hex") => createHash(algorithm).update(data).digest(encoding)
/** @throws {never} */
export const hmac = (algorithm: string, key: Data, data: Data, encoding: "hex" | "base64" | "base64url" = "hex") => createHmac(algorithm, key).update(data).digest(encoding)
export const publicKey = (key: Parameters<typeof createPublicKey>[0]) => createPublicKey(key)
export const privateKey = (key: Parameters<typeof createPrivateKey>[0]) => createPrivateKey(key)
export const keyPair = (type: "rsa" | "ec", options: { modulusLength?: number, namedCurve?: string }) =>
  type === "rsa" ? generateKeyPairSync("rsa", { modulusLength: options.modulusLength ?? 2048 }) : generateKeyPairSync("ec", { namedCurve: options.namedCurve ?? "P-256" })
export const signature = (algorithm: string | null, data: Data, key: KeyObject | Parameters<typeof sign>[2]) => new Uint8Array(sign(algorithm, data, key))
export const verified = (algorithm: string | null, data: Data, key: KeyObject | Parameters<typeof verify>[2], signed: Uint8Array) => verify(algorithm, data, key, signed)
/** @throws {never} */
export const uuid = () => randomUUID()
/** @throws {never} */
export const random = (size: number) => new Uint8Array(randomBytes(size))
/** @throws {never} */
export const checksum = (data: Data) => crc32(data)

export type Hit = { method: string, path: string, headers: IncomingHttpHeaders, body: string }
export type Answer = { status: number, headers?: Record<string, string>, body?: string }

export async function receiver(answer: (hit: Hit) => Answer | undefined) {
  const hits: Hit[] = []
  const waiting: { ready: () => boolean, resolve: () => void }[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const hit = { method: req.method ?? "GET", path: req.url ?? "/", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") }
    hits.push(hit)
    const reply = answer(hit)
    if (reply) res.writeHead(reply.status, reply.headers).end(reply.body ?? "")
    for (const waiter of waiting.filter(w => w.ready())) {
      waiting.splice(waiting.indexOf(waiter), 1)
      waiter.resolve()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return {
    port: (server.address() as AddressInfo).port,
    hits,
    until: (ready: () => boolean) => ready() ? Promise.resolve() : new Promise<void>(resolve => waiting.push({ ready, resolve })),
    close: async () => {
      server.closeAllConnections()
      server.close()
      await once(server, "close")
    }
  }
}

export function busyMs() {
  const { user, system } = process.threadCpuUsage()
  return (user + system) / 1000
}

export type Reply = { status: number, headers: IncomingHttpHeaders, body: string }

export function rawRequest(url: string, init: { method?: string, headers?: Record<string, string>, body?: string, host?: string, port?: string, path?: string } = {}) {
  return new Promise<Reply>((resolve, reject) => {
    const options = { method: init.method ?? "GET", headers: init.headers ?? {} }
    const handle = (res: import("node:http").IncomingMessage) => {
      const chunks: Buffer[] = []
      res.on("data", chunk => chunks.push(chunk))
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }))
    }
    const req = init.path === undefined ? request(url, options, handle) : request({ ...options, host: init.host, port: init.port, path: init.path }, handle)
    req.on("error", reject)
    req.end(init.body)
  })
}

export function launch(args: string[], environment: Record<string, string | undefined>, timeout?: number) {
  const child = spawn(process.execPath, args, {
    cwd: new URL("../", import.meta.url), env: environment, stdio: ["ignore", "pipe", "inherit"], ...(timeout ? { timeout } : {})
  })
  const closed = once(child, "close")
  const lines = createInterface({ input: child.stdout })
  return {
    line: async (wait?: number) => (await once(lines, "line", wait ? { signal: AbortSignal.timeout(wait) } : {}))[0] as string,
    stop: async () => {
      lines.close()
      child.kill()
      await closed
    }
  }
}

export function socket(url: string, headers?: Record<string, string>) {
  const ws = new WebSocket(url, (headers ? { headers } : undefined) as never)
  const inbox: string[] = []
  const waiting: ((data: string) => void)[] = []
  ws.addEventListener("message", event => {
    const data = String(event.data)
    const wake = waiting.shift()
    if (wake) wake(data)
    else inbox.push(data)
  })
  const closed = new Promise<number>(resolve => ws.addEventListener("close", event => resolve(event.code)))
  const opened = new Promise<boolean>(resolve => {
    ws.addEventListener("open", () => resolve(true))
    ws.addEventListener("error", () => resolve(false))
  })
  return {
    opened,
    closed,
    next: () => inbox.length ? Promise.resolve(inbox.shift() as string) : new Promise<string>(resolve => waiting.push(resolve)),
    pending: () => inbox.length,
    send: (data: string | Uint8Array<ArrayBuffer>) => ws.send(data),
    close: () => ws.close()
  }
}
