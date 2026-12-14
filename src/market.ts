import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { graphic } from "./search.ts"
import { routes } from "./workspace.ts"

type Asset = {file:string,sha256:string}
const types = {svg:"image/svg+xml",jpg:"image/jpeg",png:"image/png"}
const base = new URL("../emulators/market/",import.meta.url)
const index = readFileSync(new URL("index.json",base))
const files = new Map([["/art/index.json",{body:index,type:"application/json"}]])
for (const item of JSON.parse(index.toString()) as Asset[]) {
  if (!/^[a-z]+-[0-9]+\.(svg|png|jpg)$/.test(item.file)) throw new Error("Invalid market asset.")
  const body = readFileSync(new URL(item.file,base))
  if (createHash("sha256").update(body).digest("hex") !== item.sha256) throw new Error("Market artwork has changed.")
  const type = item.file.split(".").at(-1) as keyof typeof types
  if (type === "svg" && /<(?:script|foreignObject|iframe|image|use|animate|style)|\shref=|\son\w+=|url\(/i.test(body.toString()))
    throw new Error("Expected a static graphic.")
  files.set("/art/" + item.file,{type:types[type],body})
}
export const marketAsset = (path:string) => files.get(path)

type Control = (action: string,label: string) => string
type Form = (action: string,label: string,fields?: string,style?: string) => string
const siteLogo = (id:string,body:string) => `<a href="#${id}-home" data-submit="${id}-home" data-story='spec/index.md, "Story: Find and select"' data-quint="search" data-action="search">${body}</a>`
const linkHome = (nav:string,id:string) => nav.replace("<form ",`<form id="${id}-home" `)

// spec/index.md, "Story: Find and select"
export function taskMarket(nav:string,search:string,shortcuts:string,landing:boolean) {
  const artwork = ["tl","tr","bl","br"].map((pos,i) => `<img class="tr-hero-b__art tr-hero-b__art--${pos}" alt="" src="/art/taskrabbit-${i+2}.png">`)
  const brand = siteLogo("tr",files.get("/art/taskrabbit-0.svg")!.body.toString())
  const header = `<div class="task-nav"><h1>${brand}</h1>${linkHome(nav,"tr")}</div>`
  return `<section class="mast task-market">${header}${landing ? `
    <section class="tr-hero-b" aria-labelledby="tr-hero-b-title">
      <div class="tr-hero-b__clip">${artwork.join("")}</div>
      <h1 class="tr-hero-b__title" id="tr-hero-b-title">Bring the holiday magic with a little help at home.</h1>
      <div id="tr-hero-b-search-slot" class="tr-hero-b__search">${search}</div>
      <div class="tr-hero-b__tasks"><p class="tr-hero-b__label" id="tr-hero-b-label">Popular holiday tasks</p>${shortcuts}</div>
    </section>` : `<div class="tr-compact">${search}</div>`}</section>`
}

export function groceries(nav:string,search:string,landing:boolean,count:number,form:Form,showCart:boolean) {
  const logo = siteLogo("ic",'<img width="150" height="24" alt="Instacart home" class="e-1uj57i3" src="/art/instacart-0.svg">')
  const filters = ["All","Produce","Dairy","Bakery","Pantry"].map(text =>
    form("search",text,`<input type="hidden" name="q" value="${text === "All" ? "" : text}">`,"filter"))
  return `<section class="mast ic-market">
    <div class="ic-top"><h1 class="e-v0y5ct">${logo}</h1>${search}
      <div class="tray">${count && showCart ? `<a href="#shopping-cart">Cart (${count})</a>` : `<span>Cart (${count})</span>`}</div></div>
    ${linkHome(nav,"ic")}
    ${landing ? `<div class="e-1bacjr1"><div class="e-1jb18bj">
      <div><h1 class="e-gbgzrx" id="homepage-hero-heading">Order groceries for delivery or pickup today</h1><p>Harbor Market · New York City</p></div>
      <img src="/art/grocery-0.jpg" alt="Avocados, grapes and fresh produce"></div></div>` : ""}
    <div class="ic-filters" aria-label="Departments">${filters.join("")}</div>
  </section>`
}

function rideMap() {
  return `<svg class="route-map" role="img" aria-label="Simulated route to Penn Station" viewBox="0 0 576 576">
    <defs><pattern id="blocks" width="77" height="27" patternUnits="userSpaceOnUse" patternTransform="rotate(-27)">
    <rect width="77" height="27" fill="#fff"/><rect x="4" y="2" width="70" height="23" rx="3" fill="#eae7e1"/></pattern></defs>
    <rect width="576" height="576" fill="#a8d6eb"/>
    <path d="M0 276L190 576H0M0 0H576V192L512 230L536 284L523 334L576 456V576H317L0 29Z" fill="url(#blocks)"/>
    <path d="M326 0H421L478 99L393 142Z" fill="#b6dcb5"/>
    <path d="M26 128L258 576M173 0L471 576M456 0L576 233M152 343L576 126M280 562L576 412" stroke="#fff" stroke-width="9" fill="none"/>
    <path d="M212 372L185 319L323 249L277 159L375 109" fill="none" stroke="#111" stroke-linejoin="round" stroke-width="5"/>
    <g font-family="Arial,sans-serif" fill="#51565a" font-size="13">
      <text x="77" y="71">HELL'S KITCHEN</text><text x="370" y="313">MIDTOWN</text><text x="335" y="492">NOMAD</text>
      <text x="114" y="478" transform="rotate(63 114 478)">Hudson River</text></g>
    <circle cx="212" cy="372" r="11" stroke="#111" stroke-width="6" fill="white"/><rect x="366" y="100" width="18" height="18"/>
    <g font-family="Arial,sans-serif" font-size="17" text-anchor="middle">
      <rect x="175" y="395" height="36" width="84" fill="white" rx="6"/><text x="217" y="418">Home</text>
      <rect x="307" y="48" height="36" width="136" fill="white" rx="6"/><text x="375" y="71">Penn Station</text>
    </g><rect x="12" y="534" width="145" height="30" rx="6" fill="white"/><text x="24" y="554" font-family="Arial" font-size="14">Example route</text>
  </svg>`
}

export function rides(nav:string,search:string,landing:boolean,control:Control) {
  const top = `<div class="ride-header"><h1>Uber</h1>${nav}</div>`
  const pickup = `<div class="css-ldbowJ" data-pickup="">
    <label class="css-hGwzUd" for="rv-pudo-select-pickup"><span>Pickup location</span></label>
    <div data-testid="pudo-select-v2" class="css-gpyJyz">
      <div class="css-ShtPf">${graphic("pickup")}<div class="css-fTxkwt">
        <div class="css-iHtoGj"><input id="rv-pudo-select-pickup" class="css-kTlBRW" role="combobox"
          aria-label="Pickup location needs to be filled in" aria-expanded="false" aria-haspopup="listbox"
          aria-autocomplete="list" aria-controls="ride-origins" data-testid="dotcom-ui.pickup-destination.input.pickup" tabindex="0"
          placeholder="Pickup location" autocomplete="off"></div>
        <label for="rv-pudo-select-pickup" data-testid="dotcom-ui.pickup-destination.placeholder.pickup" class="css-haBitS">Pickup location</label>
      </div><button type="button" aria-label="Auto-fill my location" data-home=""><span class="only-at">Use demo home</span>➤</button></div>
    </div>
    <div id="ride-origins" data-suggestions="" role="listbox" aria-label="Pickup locations" hidden>
      ${routes.map((place,i) => `<div id="origin-${i}" role="option" aria-selected="false" data-search="${place}">${place}</div>`).join("")}
    </div><p class="pickup-error" role="alert" hidden>Choose a pickup location from the list.</p></div>`
  const see = control("search","See prices").replace('<button type="submit"','<a href="#ride-search" data-submit="ride-search" aria-label="See prices" class="css-grlaxc" data-testid="button"').replace("</button>","</a>")
  const destination = search.replace("<form ",'<form id="ride-search" ')
    .replace('<div class="css-ShtPf">',() => `<div class="css-ShtPf">${graphic("dropoff")}`)
    .replace(">Enter destination</label>",">Dropoff location</label>")
  const planner = `<section class="ride-planner">
    <div><p class="city">● &nbsp; New York City, US</p><h1 class="css-bIdYaZ">Request a ride</h1>
      <div class="ride-fields">${pickup}${destination}</div>
      <div class="ride-now"><div>Date<strong>Today</strong></div><div>Time<strong>Now</strong></div></div>
      <p>Choose a demo pickup or leave it blank for Home. Compare rides before confirming.</p>
      <div data-testid="cta-group-container" class="css-MloVC">${see}</div>
    </div>${rideMap()}</section>`
  return `<section class="mast ride-mast">${top}${landing ? planner : `<div class="route-search">${search}</div>`}</section>`
}
