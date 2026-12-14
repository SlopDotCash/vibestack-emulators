import type { Item, Site } from "./catalog.ts"
import { workspaceMark } from "./marks.ts"
import { mailLabels, type Workspace } from "./workspace.ts"

const paths = {
  close:"M6 6l12 12M18 6 6 18",
  menu:"M3 6h18M3 12h18M3 18h18",
  search:"M17 17l4 4M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z",
  filter:"M3 6h8m4 0h6M3 18h12m4 0h2M3 12h2m4 0h12M11 4v4M5 10v4m10 2v4",
  edit:"M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1Zm10-10 4 4",
  inbox:"M3 12 6 4h12l3 8v7H3Zm0 0h6l1 3h4l1-3h6",
  starred:"m12 3 2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1L6.1 21l1.2-6.5-4.8-4.6L9.1 9Z",
  unread:"M21 10v9H3V5h10M3 6l9 7 4-3m6-5a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  allmail:"M3 5h18v14H3Zm0 1 9 7 9-7",
  archive:"M3 4h18v4H3Zm1 4v12h16V8m-11 4h6",
  back:"M20 12H4m7-7-7 7 7 7",
  refresh:"M20 10a8 8 0 1 0 0 5m0-11v6h-6",
  add:"M4 12h16M12 4v16",
  home:"M3 11 12 3l9 8m-2-2v12h-5v-7h-4v7H5V9",
  today:"M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16M8 14h3v3H8Z"
}

type Icon = keyof typeof paths
const icon = (name: Icon) => `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
const iconText = (name: Icon, text: string) => `${icon(name)}<span class="product-label">${text}</span>`

// spec/index.md, "Story: Find and select"
export function productivitySearch(mail: boolean, field: string, submit: string) {
  const action = submit.replace("<button ",'<button class="search-icon" aria-label="Search" title="Search" ')
    .replace(">Search</button>",">" + iconText("search","Search") + "</button>")
  if (!mail) return action + field
  const options = `<button type="button" class="search-options-btn" data-testid="search-options-btn" id="searchOptionsBtn" aria-label="Show search options" popovertarget="searchTips">${iconText("filter","Show search options")}</button>`
  const close = `<button type="button" class="close-button" aria-label="Close search" title="Close search">${iconText("close","Close search")}</button>`
  return field.replace(/<input [^>]+>/,input => `${action}<div id="searchBar" class="search-bar input-wrapper" data-testid="search-bar">${input}</div>${close}${options}`)
}

type Layout = {
  site: Site, state: Workspace["state"], matches: Item[], search: string, home: string,
  body: string, overlay: string, flash: string, exercise: string,
  form(action: string, label: string, fields?: string, style?: string): string,
  hidden(name: string, value: string): string
}

function monthPreview(rows: Item[], filter: (query: string, label: string) => string) {
  const dates = new Set(rows.map(r => r.body.slice(0,10)))
  const month = [...dates].sort()[0]?.slice(0,7)
  if (!month) return ""
  const first = new Date(month + "-01T00:00:00Z")
  const last = new Date(+first)
  last.setUTCMonth(last.getUTCMonth()+1,0)
  const label = first.toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"})
  const days = Array.from({length:last.getUTCDate()},(_,i) => {
    const day = String(i+1)
    const date = month + "-" + day.padStart(2,"0")
    return dates.has(date)
      ? filter(date,day).replace("<button ",`<button aria-label="Events on ${date}" title="Events on ${date}" `)
      : `<span>${day}</span>`
  })
  return `<section class="month-preview" aria-label="Dates with events"><h3>${label}</h3>
    <div>${["S","M","T","W","T","F","S"].map(day => `<b>${day}</b>`).join("")}
      ${"<span></span>".repeat(first.getUTCDay())}${days.join("")}</div></section>`
}

// spec/index.md, "Story: Exchange messages"
// spec/index.md, "Story: Find and select"
export function productivity({site,state,matches,search,home,body,overlay,flash,exercise,form,hidden}: Layout) {
  const mail = site.id === "gmail"
  const active = state.view === "home"
  const query = state.query.toLowerCase()
  const filter = (q: string,label: string) => form("search",label,hidden("q",q))
  function nav(name: Icon, label: string, html: string, current: boolean, count = 0) {
    const number = count ? `<span aria-hidden="true" class="nav-item-count" data-testid="sidebar-count-${name}">${count}</span>` : ""
    const contents = html.replace(">" + label + "</button>",() =>
      `>${icon(name)}<span class="nav-item-text">${label}</span>${number}</button>`)
    return `<div class="nav-item${current ? " active" : ""}" data-route="${name}" data-testid="sidebar-${name}">${contents}</div>`
  }
  const title = mail ? "Gmail" : "Calendar"
  const compose = form("compose","Compose").replace('gh="cm"','gh="cm" class="compose-btn"')
    .replace(">Compose</div>",">" + iconText("edit","Compose") + "</div>")
  const create = mail ? compose : active && site.actions.includes("createEvent")
    ? `<a class="create-event" href="#event-editor">${iconText("add","Create")}</a>` : ""
  const unread = site.messages.filter(row => {
    const labels = mailLabels(state,row.id)
    return labels.includes("UNREAD") && labels.includes("INBOX")
  }).length
  const links = mail
    ? nav("inbox","Inbox",home,active && !query,unread)
      + nav("starred","Starred",filter("is:starred","Starred"),active && query === "is:starred")
      + nav("unread","Unread",filter("in:inbox is:unread","Unread"),active && query === "in:inbox is:unread")
      + nav("allmail","All mail",form("messages","All mail"),state.view === "messages")
      + nav("archive","Archived",filter("in:archive","Archived"),active && query === "in:archive")
    : nav("home","Home",home,active && !query)
      + nav("today","Today",filter("2026-12-14","Today"),active && query === "2026-12-14")
  const sidebar = `<nav class="sidebar" id="sidebar" data-testid="sidebar" aria-label="Workspace">
    ${create ? `<div class="compose-btn-wrapper">${create}</div>` : ""}
    <div class="sidebar-nav" id="sidebarNav">${links}</div>
    ${mail ? "" : monthPreview(matches,filter)}
    ${exercise}</nav>`
  const tips = mail ? `<section id="searchTips" popover><h2>Search mail</h2><p>Combine a sender, subject or status.</p>
    <code>from:maya.chen@example.test</code><code>subject:"Revised itinerary"</code><code>is:unread</code></section>` : ""
  const mast = `<header class="top-bar mast" id="topBar">
    <div class="top-bar-left"><button type="button" class="menu-toggle" id="menuToggle" data-testid="menu-toggle" aria-label="Main menu" aria-controls="sidebar" aria-expanded="true">${iconText("menu","Main menu")}</button>
    <div class="logo" data-testid="${site.id}-logo">${workspaceMark(site.id === "gmail" ? "gmail" : "gcal")}<h1 class="logo-text">${title}</h1></div></div>
    ${search}${tips}<div class="top-bar-right">${form("reset","Reset run")}${form("signOut","Sign out")}
      <span class="user-avatar" id="userAvatar" data-testid="user-avatar" title="Riley Park · local practice account"><span id="userInitials">RP</span></span></div></header>`
  const list = active || state.view === "messages"
  const heading = mail ? (state.view === "messages" ? "All mail" : query ? "Search results" : "Inbox") : "Calendar"
  const refresh = state.view === "messages" ? form("messages","Refresh") : filter(state.query,"Refresh")
  const action = list ? refresh.replace("<button ",'<button class="toolbar-btn" data-testid="toolbar-refresh" title="Refresh" ')
    .replace(">Refresh</button>",">" + iconText("refresh","Refresh") + "</button>")
    : filter("",mail ? "Back to inbox" : "Back to calendar").replace("<button ",'<button data-testid="back-to-list" ')
      .replace(/>(Back to [^<]+)<\/button>/,(_text,label:string) => ">" + iconText("back",label) + "</button>")
  const toolbar = `<div class="toolbar" id="toolbar"><div class="toolbar-left">${action}${list ? `<h2>${heading}</h2>` : ""}</div></div>`
  const skip = mail ? '<nav class="TemplateHeader_headerNav" aria-label="Skip links"><a class="TemplateHeader_headerSkipDesktop" href="#mainContent">Skip to main content</a></nav>' : ""
  return `<div class="productivity" data-view="${state.view}">${skip}${mast}${sidebar}
    <main class="main-content" id="mainContent" tabindex="-1" data-testid="main-content">
    ${toolbar}${flash}<div class="content-wrapper workspace" id="contentWrapper"><section>${body}${overlay}</section></div></main></div>`
}
