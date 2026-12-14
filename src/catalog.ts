// spec/index.md, "Story: Find and select"
import { readFileSync } from "node:fs"

type Attributes = Record<string,string>
type Surface = { tag:"input" | "textarea",attrs:Attributes,wrappers:Attributes[],form:Attributes,evidence:string }
export const surfaces: Record<string,Surface> = JSON.parse(readFileSync(new URL("./surfaces.json",import.meta.url),"utf8"))

export type Item = { id: string, title: string, author: string, body: string, cents: number }
export type Site = {
  id: string, title: string, category: string, heading: string, prompt: string,
  search: {label:string,field:string}, actions: string[], items: Item[], messages: Item[], path: string, apiPath: string, readOnly?: true
}

const row = (id: string, title: string, author: string, body: string, cents = 0): Item =>
  ({ id, title, author, body, cents })

const inbox = [
  row("m1", "Observatory open night", "Maya Chen", "Would you like to meet at the Lantern Observatory on Friday at 6 pm?"),
  row("m2", "Revised itinerary", "Sam Rivera", "I moved our book club to the garden room on Thursday at 10 am."),
  row("m3", "Farmers market", "Alex Morgan", "I can pick up the apples on the way. Anything else?")
]
const mail = [
  ...inbox, row("m4", "Your order is ready", "Harbor Market", "Pickup is available at the front desk until 5 pm."),
  row("m5", "Quarterly planning", "Lantern Labs", "Please share your priorities for next quarter.")
]
const messaging = "messages readMessage reply compose writeMessage"
const social = `${messaging} profile follow unfollow post comment like unlike save unsave`
const media = "play pause"
const order = "review checkout"
function site(id: string, title: string, category: string, heading: string, prompt: string, extra: string, items: Item[], messages: Item[] = inbox): Site {
  return {
    id, title, category, heading, prompt, items,
    search: {label:surfaces[id]?.attrs["aria-label"] ?? "Search",field:surfaces[id]?.attrs.name ?? "q"},
    messages: extra.includes("messages") ? messages : [],
    path: `/sites/${id}/`, apiPath: `/api/${id}`,
    actions: ["signIn", "verify", "signOut", "reset", "search", "selectItem", ...extra.split(" ")]
  }
}

export const sites: Site[] = [
  site("craigslist", "craigslist", "Marketplace", "San Francisco · for sale", "search craigslist", `${messaging} post save unsave`, [
    row("bike", "City bicycle, 54 cm", "Sam Rivera", "Mission District · steel frame with lights and a rear rack. Pickup only. · sfc · for sale", 14500),
    row("desk", "Oak writing desk", "Alex Morgan", "Richmond · 42 inches wide. Two drawers, minor scuffs. · sfc · for sale · furniture", 6500),
    row("chair", "Folding camp chair", "Maya Chen", "Sunset · used once. Canvas seat with a carrying case. · sfc · for sale · sporting", 1800),
    row("picnic", "Picnic at the neighborhood park", "Jules Santos", "Oakland · Dec 18 · Community events and activities. Volunteers meet by the fountain. · eby"),
    row("garden", "Free herb starts", "Jamie Lee", "Palo Alto · For sale · Farm and garden plants, including basil and mint. · pen"),
    row("prints", "Screen prints for record sleeves", "Robin Hill", "Santa Cruz · Local design studio offering creative artwork and printing services. · scz", 2800),
    row("club", "Garden apartment near the ferry", "Casey Quinn", "Sausalito · Housing · Sunny one bedroom with a shared patio. · nby", 265000),
    row("coffee", "Weekend barista", "Drew Bell", "San Jose · Jobs · Coffee bar shifts with training on Saturdays and Sundays. · sby"),
    row("sky", "Photo assistant for a stargazing event", "Jesse Ward", "Monterey · Creative gigs · Dec 21 · Set up tripods and help with photos."),
    row("summer", "Box of jazz records", "Avery Young", "Sacramento · For sale · Eight records, clean sleeves, local pickup. · music", 3200),
    row("meteor", "Discussion forums for local astronomy", "Kai Silva", "Berkeley · Science and photo groups. Share meteor observations from Dec 14. · eby"),
    row("aurora", "Night photography classes", "Taylor Moore", "Fresno · Services · Events · Dec 19 · Learn long exposure outdoors.", 2500),
    row("solar", "Planetarium volunteer shifts", "Parker Lane", "San Francisco · Community · Events on Dec 16 and Dec 17. · sfc"),
    row("sedan", "Blue hatchback with roof rack", "River Davis", "Sunnyvale · Autos · 2012 compact, service records included. · sby", 470000),
    row("bread", "Baker looking for early shifts", "Skylar Miles", "Bakersfield · Resumes · Seven years of bread and pastry experience.")
  ], [row("m1", "City bicycle, 54 cm", "Sam Rivera", "Yes, it is still available. Would Saturday work?"), ...inbox.slice(1)]),
  site("linkedin", "LinkedIn", "Social", "Professional feed", "Search people and posts", `${social} friend`, [
    row("lantern", "Hiring a product designer", "Maya Chen", "We are growing the design team at Lantern Labs. The role is remote."),
    row("access", "Accessible charts at work", "Sam Rivera", "We added a table view and keyboard navigation to every dashboard."),
    row("meet", "Coffee with founders", "Alex Morgan", "Join us to discuss building teams across time zones.")
  ]),
  site("x", "X / Twitter", "Social", "For you", "Search", social, [
    row("launch", "Lantern is live", "Maya Chen", "The night sky map just shipped. What would you add next? #astronomy"),
    row("market", "Saturday market", "Alex Morgan", "First strawberries of the season spotted on 8th Street."),
    row("club", "Book club", "Sam Rivera", "Our vote for next month is open. Send me your pick.")
  ]),
  site("tiktok", "TikTok", "Social", "For You", "Search videos and creators", `${social} ${media}`, [
    row("sky", "Night sky in 15 seconds", "Maya Chen", "A quick guide to finding the North Star. #stargazing #Education"),
    row("eclipse", "A passing eclipse", "Sam Rivera", "Watch the solar corona emerge at totality. #eclipse · Daily Life"),
    row("solar", "Eight planets in motion", "Alex Morgan", "One trip through the solar system. #space"),
    row("aurora", "The northern lights", "Sam Rivera", "A green curtain above the ridge. #Nature"),
    row("lunar", "A month on the Moon", "Alex Morgan", "From new to full in seconds. #Science"),
    row("meteor", "Perseid meteor shower", "Maya Chen", "Shooting stars over Lantern Observatory. #Nature")
  ]),
  site("instagram", "Instagram", "Social", "Home", "Search people and posts", social, [
    row("sunrise", "Sunrise over the bay", "Maya Chen", "First light on the trail. #outdoors"),
    row("garden", "Spring in the garden", "Alex Morgan", "Dahlias from the neighborhood garden. #flowers"),
    row("prints", "New prints", "Sam Rivera", "A weekend in the workshop. #letterpress")
  ]),
  site("facebook", "Facebook", "Social", "News feed", "Search Facebook", `${social} friend`, [
    row("picnic", "Neighborhood picnic", "Maya Chen", "Bring a blanket to the park on Saturday. Who can bring plates?"),
    row("club", "Garden club", "Sam Rivera", "Free tomato seedlings at the library this weekend."),
    row("movie", "Movie night", "Alex Morgan", "We picked a comedy for our next outdoor screening.")
  ]),
  site("chase", "Chase", "Services", "Demo checking · Pay bills", "Search payees", `${order} ${messaging}`, [
    row("power", "Lantern Electric", "Utilities", "Monthly power bill · due December 21", 6420),
    row("fiber", "Harbor Internet", "Utilities", "Internet service · due December 24", 4500),
    row("water", "City Water", "Utilities", "Water service · due December 28", 2895)
  ], [row("m1", "December statement", "Demo support", "Your synthetic monthly statement is ready."),row("m2", "Payment question", "Billing team", "Which demo payee would you like to review?")]),
  site("youtube", "YouTube", "Media", "Recommended", "Search", `profile follow unfollow post comment like unlike save unsave ${media}`, [
    row("solar", "Tour of the Solar System", "Maya Chen", "Eight planets and a very bright star. Science for beginners."),
    row("sky", "Finding the North Star", "Sam Rivera", "A clear winter night in the mountains."),
    row("eclipse", "The Moon crosses the Sun", "Alex Morgan", "How to recognize a total eclipse."),
    row("aurora", "What makes an aurora?", "Sam Rivera", "Northern lights beyond the summit."),
    row("lunar", "Phases of the Moon", "Alex Morgan", "One lunar month, from crescent to crescent."),
    row("meteor", "How to watch the Perseids", "Maya Chen", "Follow a meteor shower over Lantern Observatory.")
  ]),
  site("spotify", "Spotify", "Media", "Made for you", "What do you want to play?", `profile follow unfollow save unsave playlist ${media}`, [
    row("moon", "Moonlit Avenue", "Maya Chen", "Night Train · 3:15"),
    row("summer", "Summer Drive", "Sam Rivera", "Coastlines · 4:08"),
    row("blue", "Harbor Blues", "Alex Morgan", "Back Porch · 2:54")
  ]),
  site("instacart", "Instacart", "Marketplace", "Harbor Market", "Search groceries", `addToCart removeFromCart ${order} ${messaging}`, [
    row("apples", "Honeycrisp apples", "Produce", "One pound · orchard grown", 329),
    row("milk", "Oat milk", "Dairy alternatives", "Half gallon · unsweetened", 449),
    row("bread", "Sourdough bread", "Bakery", "Fresh baked · 16 oz", 525),
    row("bananas", "Organic bananas", "Produce", "Bunch · six bananas", 190),
    row("eggs", "Large brown eggs", "Dairy", "One dozen · pasture raised", 599),
    row("coffee", "Medium roast coffee", "Pantry", "Whole beans · 12 oz", 1250)
  ], [row("m1", "Shopping update", "Alex Morgan", "Would green apples work as a substitute?")]),
  site("uber", "Uber", "Services", "Where to?", "Enter destination", `${order} cancelBooking ${messaging}`, [
    row("station", "Penn Station", "Midtown", "Seventh Avenue · 15 min", 1625),
    row("park", "Central Park Zoo", "Upper East Side", "Fifth Avenue · 22 min", 2150),
    row("airport", "JFK Airport", "Queens", "Terminal 4 · 55 min", 5900)
  ], [row("m1", "Pickup location", "Sam Rivera", "I will meet you by the main entrance.")]),
  site("taskrabbit", "Taskrabbit", "Services", "Book a tasker", "What do you need help with?", `profile ${order} cancelBooking ${messaging}`, [
    row("desk", "Furniture assembly", "Maya Chen", "4.9 stars · 121 tasks · desks and shelves", 4200),
    row("move", "Help moving", "Sam Rivera", "4.8 stars · 86 tasks · packing and lifting", 5500),
    row("clean", "Home cleaning", "Alex Morgan", "5 stars · 44 tasks · supplies included", 3900),
    row("lights", "Hanging Lights", "Sam Rivera", "4.8 stars · 86 tasks · indoor string lighting", 4800),
    row("decor", "Holiday Decorating", "Alex Morgan", "5 stars · 44 tasks · custom arrangements", 4500),
    row("tree", "Tree Setup", "Maya Chen", "4.9 stars · 121 tasks · ornaments and tree trim", 4200),
    row("wrap", "Gift Wrapping", "Alex Morgan", "5 stars · 44 tasks · wrapping paper included", 3100),
    row("errands", "Running Errands", "Sam Rivera", "4.8 stars · 86 tasks · local pickups", 3700),
    row("storage", "Storage", "Maya Chen", "4.9 stars · 121 tasks · office organization", 5100),
    row("snow", "Snow Removal", "Sam Rivera", "4.8 stars · 86 tasks · sidewalks and driveways", 5500)
  ]),
  site("wikipedia", "Wikipedia", "Knowledge", "The free encyclopedia", "Search Wikipedia", "editArticle comment save unsave", [
    row("solar", "Solar System", "Astronomy", "The Solar System includes the Sun, eight planets and a large population of smaller objects. Earth is the third planet from the Sun."),
    row("lantern", "Lantern Observatory", "Local history", "This fictional observatory opened in 1986. The east dome houses a reflecting telescope and a small library."),
    row("garden", "Community garden", "Horticulture", "A community garden is a shared plot of land. Gardeners may share harvests or maintain individual beds.")
  ]),
  site("google", "Google", "Knowledge", "Search", "Search", "save unsave", [
    row("lantern", "Lantern Observatory | Visitor information", "lantern.test", "Public hours are Friday 6–10 pm. Admission is free. Use the garden entrance."),
    row("solar", "Solar System · Encyclopedia", "encyclopedia.test", "Explore the Sun, our eight planets and their many moons."),
    row("garden", "Lantern community garden", "garden.test", "Garden volunteers meet on Saturday mornings at 9 am."),
    row("recipes", "Apple pie recipe", "bakery.test", "Sliced apples, cinnamon and a butter crust. Bake for 45 minutes.")
  ]),
  site("cloudflare", "Cloudflare", "Services", "Websites", "Search websites and DNS records", "addRecord deleteRecord", [
    row("lantern", "lantern.test", "Active", "DNS · A · www · 192.0.2.12"),
    row("harbor", "harbor.test", "Active", "DNS · A · www · 192.0.2.21")
  ]),
  site("gmail", "Gmail", "Productivity", "Inbox", "Search mail", `${messaging} archive star unstar profile`, mail, mail),
  site("gcal", "Google Calendar", "Productivity", "Calendar", "Search calendar", "createEvent deleteEvent respond", [
    row("planning", "Planning meeting", "Maya Chen", "2026-12-14 09:00 · Design studio"),
    row("club", "Book club", "Sam Rivera", "2026-12-17 10:00 · Garden room"),
    row("lantern", "Observatory open night", "Maya Chen", "2026-12-18 18:00 · Lantern Observatory")
  ])
]

// spec/index.md, "Story: Find and select"
const browsing = new Set(["signIn", "verify", "signOut", "reset", "search", "selectItem", "profile", "messages", "readMessage"])

export function scopedSite(site: Site, readOnlySites?: ReadonlySet<string>): Site {
  return readOnlySites?.has(site.id)
    ? { ...site, readOnly: true, actions: site.actions.filter(action => browsing.has(action)) }
    : site
}

export function catalog(available: Site[]) {
  return { version: 1, sites: available.map(({ id, title, category, path, apiPath, actions, search, readOnly }) =>
    ({ id, title, category, path, apiPath, actions, search, readOnly })) }
}
