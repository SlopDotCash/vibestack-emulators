import { readFileSync } from "node:fs"
import { createDecisionServer } from "./data/decision/index.ts"
import { dataProviders } from "./data/index.ts"
import { baseUrlNames, baseUrlPaths } from "./environment.ts"
import { createGoogleEmulator } from "./grace/google.ts"
import { createGroceryEmulator } from "./grace/grocery.ts"
import { createGooglePlacesEmulator } from "./grace/google-places.ts"
import { createRideDispatchEmulator } from "./grace/shared.ts"
import { createCartesiaEmulator } from "./grace/cartesia.ts"
import { createOpenAiEmulator } from "./grace/openai.ts"
import { createCerebrasEmulator } from "./grace/cerebras.ts"
import { createCloudflareAiEmulator } from "./grace/cloudflare-ai.ts"

export const providers = {
  ...dataProviders,
  jev: createDecisionServer,
  google: createGoogleEmulator,
  grocery: createGroceryEmulator,
  "google-places": createGooglePlacesEmulator,
  rides: (options: { host: string, port: number }) => createRideDispatchEmulator({
    label: "Demo rides", tripPrefix:"ride", defaultProvider:"Uber"
  }, options),
  cartesia: createCartesiaEmulator,
  openai: createOpenAiEmulator,
  cerebras: createCerebrasEmulator,
  "cloudflare-ai": createCloudflareAiEmulator
}

export async function startProvider(id: string, port = 0) {
  if (!Object.hasOwn(providers, id)) throw new Error("Choose a provider: " + Object.keys(providers).join(", "))
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid PORT")
  return providers[id as keyof typeof providers]({ host:"127.0.0.1", port })
}

if (import.meta.main) {
  const service = process.argv[2]
  let names: string[] | undefined
  if (process.argv.slice(3).includes("--json")) {
    type Entry = { service:string, baseUrlEnv:string }
    const { entries }: { entries:Entry[] } = JSON.parse(readFileSync(new URL("./manifest.json",import.meta.url),"utf8"))
    const entry = entries.find(e => e.service === service)
    if (!entry) throw new Error("Unregistered provider")
    names = baseUrlNames(entry)
  }
  const server = await startProvider(service,Number(process.env.PORT ?? 0))
  const { origin } = server
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal, () => { void server.stop() })
  const paths = Object.entries(baseUrlPaths[service] ?? {})
  const line = names ? JSON.stringify({service,origin,environment:Object.fromEntries([
    ...names.map(name => [name,origin]), ...paths.map(([name,path]) => [name,origin+path])
  ])})
    : `${service} · ${origin}`
  process.stdout.write(line + "\n")
}
