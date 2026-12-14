export const baseUrlAliases: Readonly<Record<string,readonly string[]>> = {
  jev:["TYPESAFE_API_BASE_URL"],
  "google-places":["GOOGLE_PLACES_API_URL"],
  "connectivity-check":["VITE_CONNECTIVITY_CHECK_BASE_URL"],
  google:["VITE_GOOGLE_API_BASE_URL"],
  grocery:["INSTACART_BASE_URL"]
}

export function baseUrlNames({service,baseUrlEnv}: {service:string,baseUrlEnv:string}) {
  if (!/^[A-Z][A-Z0-9_]*_(URL|ORIGIN)$/.test(baseUrlEnv)) throw new Error("Invalid base URL variable")
  return [baseUrlEnv,...(baseUrlAliases[service] ?? [])]
}

export const baseUrlPaths: Readonly<Record<string,Readonly<Record<string,string>>>> = {
  jev:{
    CLOUDFLARE_AI_GATEWAY_URL:"/client/v4/accounts/acct-1/ai/run",
    CLOUDFLARE_AI_BASE_URL:"/client/v4"
  },
  network:{
    GOOGLE_PLACES_BASE_URL:"/google/places/v1",
    YELP_API_BASE_URL:"/venues/yelp/v3",
    YELP_MCP_URL:"/mcp/yelp",
    ATS_GREENHOUSE_BASE_URL:"/ats/greenhouse",
    ATS_LEVER_BASE_URL:"/ats/lever",
    ATS_ASHBY_BASE_URL:"/ats/ashby",
    INDEED_MCP_URL:"/mcp/jobs",
    ADZUNA_API_BASE_URL:"/jobs/adzuna",
    UPWORK_API_BASE_URL:"/exchange/upwork",
    YC_API_BASE_URL:"/jobs/yc",
    TASKRABBIT_API_BASE_URL:"/exchange/taskrabbit/v1",
    HN_ALGOLIA_BASE_URL:"/discovery/hn",
    PUBLIC_EVENTS_FEED_URL:"/public-events/nyc-parks.json",
    MUNICIPAL_OPENDATA_BASE_URL:"/municipal",
    LUMA_API_BASE_URL:"/events/luma",
    EVENTBRITE_API_BASE_URL:"/events/eventbrite",
    MEETUP_GRAPHQL_URL:"/events/meetup/gql-ext",
    OBSERVATORY_TILE_URL:"/tiles/{z}/{x}/{y}.png"
  }
}
