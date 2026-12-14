import { readFileSync } from "node:fs"
import { renderPortal } from "../emulators/wikipedia/portal.mjs"
import { music } from "./music.ts"
import { directoryMark } from "./marks.ts"
import { illustration } from "./illustrations.ts"
import { classifiedDirectory, googleControls, googleLayout, searchIcon } from "./search.ts"
import { taskMarket, rides, groceries } from "./market.ts"
import { videoLayout } from "./video.ts"
import { article, dnsDocs } from "./reference.ts"
import { calendarWidget } from "./calendar.ts"
import { taskFor } from "./tasks.ts"
import { billDesk } from "./billdesk.ts"
import { social, socialSite } from "./social.ts"
import { conversations } from "./conversations.ts"
import { productivity, productivitySearch } from "./productivity.ts"
import { sites, surfaces, type Site, type Item } from "./catalog.ts"
import { records, byId, results, recipients, marked, latest, playing, money, basket, cartTotal, windows, routes, tiers, quote, receipts, dnsRecords, type Workspace } from "./workspace.ts"

const buttons = new Map(readFileSync(new URL("./buttons.html", import.meta.url),"utf8").trim().split(/\r?\n/)
  .map(markup => [markup.match(/data-quint="([^"]+)"/)![1], markup]))

export function esc(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;")
}
const attrs = (fields: Record<string,string>) => Object.entries(fields)
  .map(([key,value]) => `${key}="${esc(value)}"`).join(" ")
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${esc(value)}">`
const select = (label: string, name: string, options: string[]) =>
  `<label>${label}<select name="${name}" required>${options.map(v => `<option>${esc(v)}</option>`).join("")}</select></label>`
const input = (label: string, name: string, type = "text", value = "", required = true) =>
  `<label>${label}<input name="${name}" type="${type}"${required ? " required" : ""} maxlength="160" value="${esc(value)}"></label>`
const textArea = (label: string, text = "") => `<label>${label}<textarea name="text" required maxlength="1500" rows="3">${esc(text)}</textarea></label>`
const actionId = (item: string) => hidden("item", item)
export const documentPage = (title: string, run: string, content: string, id = "directory") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} · Local simulation</title><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"></head>
  <body class="${id}"><header class="bar"><a href="/?run=${run}"><b>V</b> Vibestack</a><strong>Local simulation</strong><span>Synthetic data only · Nothing leaves this workspace</span><code>${run}</code></header>${content}</body></html>`

// spec/index.md, "Story: Enter a simulation"
export function directory(run: string, available = sites) {
  const teaser: Record<string,string> = {
    craigslist:"Find a listing, contact a seller or post an ad.",
    linkedin:"Search the feed, connect and message a colleague.",
    x:"Explore posts, follow people and join a thread.",
    tiktok:"Play a short video and leave a comment.",
    instagram:"Browse a photo grid, save a post and send a note.",
    facebook:"Find friends and share an update.",
    chase:"Review bills, schedule a payment and read secure mail.",
    youtube:"Watch a video, comment or subscribe to a channel.",
    spotify:"Find a track and add it to a playlist.",
    instacart:"Shop groceries, pick a window and place an order.",
    uber:"Choose a destination, compare rides and request a pickup.",
    taskrabbit:"Compare taskers and book a time.",
    wikipedia:"Find an article, edit the text or join the talk page.",
    google:"Search a local index and save a result.",
    cloudflare:"Inspect a zone and manage its DNS records.",
    gmail:"Search mail, organize a thread and send a reply.",
    gcal:"Find a meeting, respond or create a new event."
  }
  return documentPage("Website directory", run, `<main>
  <div class="welcome"><div><span class="eyebrow">Browser lab · ${sites.length} websites</span>
  <h1>Choose a simulation</h1><p>Share a run across browsers and APIs, or give each agent its own name.</p></div>
  <form class="run" action="/"><label>Run name<input required name="run" value="${run}" pattern="[a-zA-Z0-9_\\-]{1,64}"></label><button>Open run</button></form></div>
  <nav class="directory-tools" aria-label="Developer tools"><a href="/guide?run=${run}">Setup and coverage</a><a href="/references?run=${run}">Public references</a><a href="/registry?run=${run}">API servers and sources</a>
    <a href="/api/tasks?run=${run}">Agent tasks</a><a href="/api/catalog?run=${run}">JSON catalog</a><a href="/api/upstream">Source index JSON</a></nav>
  <nav class="cards" aria-label="Simulations">${available.map(site => `<a class="tile ${site.id}" href="${site.path}?run=${run}">
    <div class="tile-meta">${directoryMark(site.id)}<span>${site.category}</span></div><h2>${site.title} <span aria-hidden="true">→</span></h2><p>${site.readOnly ? "Search and read only." : teaser[site.id]}</p>
    <small>${site.actions.length} actions</small></a>`).join("")}</nav>
    <footer>Independent practice environments. The names and marks identify the services being simulated.
      <a href="/marks/index.json">Public sources and asset hashes</a></footer></main>`)
}

export function page(site: Site, run: string, w: Workspace, error = "") {
  const s = w.state
  const supports = (action: string) => site.actions.includes(action)
  const url = site.path + "?run=" + run
  function localControl(action: string, label: string) {
    const template = buttons.get(action) ?? buttons.get("participate")!
    const control = template.replace("{action}", action).replace("{label}", () => esc(label))
    const observed = (extra: string) => control.replace('<button type="submit"',() => '<button ' + extra)
    if (site.id === "gmail" && (action === "compose" && label === "Compose" || action === "writeMessage")) {
      const identity = action === "compose" ? 'gh="cm" id="compose-btn" data-testid="compose-btn"' : 'id="composeSendBtn" data-testid="compose-send" aria-label="Send (Ctrl-Enter)"'
      return control.replace('<button type="submit"',`<div role="button" tabindex="0" ${identity} data-submit=""`).replace("</button>","</div>")
    }
    if (site.id === "gmail" && action === "reply") return observed('type="submit" data-testid="reply-btn"')
    if (action === "search" && label === "Search") {
      if (site.id === "craigslist") return observed('type="submit" aria-label="Search"')
      if (site.id === "youtube") return observed('type="submit" class="ytSearchboxComponentSearchButton" title="Search" aria-label="Search"')
      if (site.id === "taskrabbit") return observed('type="' + (s.query.trim() ? "submit" : "button") + '" tabindex="0" class="MuiButtonBase-root MuiButton-root MuiButton-contained MuiButton-containedPrimary MuiButton-sizeMedium MuiButton-containedSizeMedium MuiButton-colorPrimary MuiButton-disableElevation TRButton-Root mui-zbcbvi" data-testid="searchButton"')
      if (site.id === "wikipedia") return observed('type="submit" class="cdx-button cdx-search-input__end-button"')
      if (site.id === "instacart") return observed('type="submit" class="e-1u55v2j" aria-label="Search"')
      if (site.id === "google") {
        const native = control.replace('<button type="submit"', '<input type="submit" role="button" name="btnK" value="Google Search" aria-label="Google Search" class="gNO89b" tabindex="0" data-submit=""').replace("Search</button>", "")
        return observed('type="submit" aria-label="Search"') + native
      }
    }
    if (site.id === "x") {
      const ids: Record<string,string> = { like:"like",save:"bookmark",comment:"reply" }
      const id = action === "compose" && label === "Message" ? "sendDMFromProfile" : ids[action]
      if (id) return observed(`type="button" role="button" data-testid="${id}" aria-label="${esc(label)}" data-submit=""`)
    }
    if (site.id === "tiktok" && action === "compose" && label === "Message")
      return observed('type="button" class="tux-button__element__ZBq38f_v1_8_0" data-e2e="message-button" data-testid="tux-web-button" data-submit=""')
    if (site.id === "linkedin" && action === "follow") return observed('type="button" aria-label="Follow" data-submit=""')
    if (site.id === "instagram" && action === "compose" && label === "Message")
      return control.replace('<button type="submit"','<div role="button" tabindex="0" data-submit=""').replace("</button>","</div>")
    if (site.id === "spotify" && action === "search" && label === "Search")
      return observed('type="submit" data-testid="search-icon" aria-label="Search" tabindex="-1"')
    if (site.id === "spotify" && action === "search" && label === "Home") return observed('type="submit" data-testid="home-button" aria-label="Home"')
    return control
  }
  function form(action: string, label: string, fields = "", style = "inline") {
    if (!supports(action)) return ""
    const control = localControl(action,label)
    const formAttrs = style === "search" ? surfaces[site.id]?.form : undefined
    const classes = [style,formAttrs?.class].filter(Boolean).join(" ")
    const identity = formAttrs?.id ? `id="${esc(formAttrs.id)}"` : ""
    const withIcon = style === "search" && ["youtube","instacart","taskrabbit"].includes(site.id)
      ? searchIcon(control,site.id + "-find") : control
    const content = style === "search" && ["gmail","gcal"].includes(site.id)
      ? productivitySearch(site.id === "gmail", fields, control) : style !== "search" ? fields + control : site.id === "spotify"
      ? '<div class="e-101111-form-input-icon__icon e-101111-form-input-icon__icon--leading">' + control + "</div>" + fields : site.id === "google"
      ? googleControls(fields,control,localControl("selectItem","Lucky")) : site.id === "instacart"
        ? withIcon + fields : fields + withIcon
    return `<form method="post" action="${url}" class="${classes}" ${identity} ${style === "search" ? 'role="search"' : ""}>
      ${hidden("version",w.version)}${hidden("operation",action)}${content}</form>`
  }
  const button = (action: string, label: string, item: string) => form(action, label, actionId(item))
  const mission = taskFor(site, run, s)
  const completed = site.readOnly ? "✓ Research complete" : "✓ Task completed"
  const exercise = `<details class="mission"><summary>${mission.completed ? completed : "Practice task"}</summary><p>${esc(mission.instruction)}${mission.requiresConfirmation ? " Ask for confirmation before committing the action." : ""}</p></details>`
  const flash = error ? `<p role="alert">${esc(error)}</p>` : ""
  const controls = s.phase === "Active" && (site.id === "facebook" && s.view === "profile" || ["craigslist","instagram","linkedin","x","taskrabbit","tiktok","google","cloudflare","gmail","gcal","youtube","spotify","instacart","uber"].includes(site.id))
    ? '<script src="/controls.js" defer></script>' : ""
  const shell = (body: string) => documentPage(site.title, run, `${controls}<main>${flash}${body}${exercise}</main>`, site.id)
  const heading = `<span class="eyebrow">${site.category} simulation${site.readOnly ? " · Read-only research" : ""}</span><h1>${site.title}</h1>`
  if (s.phase === "Guest") return shell(`<section class="login">${heading}<p>Practice with the demo account.</p><article><strong>Riley Park</strong><p>riley@example.test</p>${form("signIn","Sign in")}</article><p>No real password or personal details are needed.</p></section>`)
  if (s.phase === "Challenge") return shell(`<section class="login">${heading}<h2>Two-step verification</h2><p>Choose the response from your simulated device.</p>
    ${form("verify","Verify",`<fieldset><legend>Demo approval</legend><label><input type="radio" name="approved" value="true" checked> Approve sign-in</label><label><input type="radio" name="approved" value="false"> Deny sign-in</label></fieldset>`,"stack")}
    ${form("signOut","Cancel")}</section>`)

  // spec/index.md, "Story: Find and select"
  const surface = surfaces[site.id]
  const suggestions = surface?.attrs["aria-controls"] ?? (surface?.attrs.role === "combobox" ? "results-" + site.id : "")
  const field = {
    ...(suggestions ? {"aria-controls":suggestions,"aria-expanded":"false"} : {}),
    ...(surface?.tag === "textarea" ? {} : {type:["gmail","gcal"].includes(site.id) ? "search" : "text"}),
    ...(surface ? surface.attrs : {placeholder:site.prompt}),
    name:site.search.field,"aria-label":site.search.label
  }
  let inputMarkup = surface?.tag === "textarea"
    ? `<textarea ${attrs(field)}>${esc(s.query)}</textarea>`
    : `<input ${attrs(field)} value="${esc(s.query)}">`
  if (site.id === "wikipedia") inputMarkup += '<span class="cdx-text-input__icon cdx-text-input__start-icon"></span>'
  if (site.id === "google") inputMarkup = '<div class="svBvU"></div>' + inputMarkup
  if (site.id === "uber") inputMarkup += '<div class="css-fPCXf"></div>'
  for (const wrapper of surface?.wrappers ?? []) {
    inputMarkup = `<div ${attrs(wrapper)}>${inputMarkup}</div>`
    if (site.id === "uber" && wrapper.class === "css-iHtoGj") {
      inputMarkup += '<label for="rv-pudo-select-drop0" data-testid="dotcom-ui.pickup-destination.placeholder.destination.drop0" class="css-haBitS">Enter destination</label>'
    }
  }
  if (site.id === "uber") inputMarkup = `<div class="css-ldbowJ"><div><label class="css-hGwzUd" for="rv-pudo-select-drop0"><p class="css-bCQvnA">Dropoff location</p></label><div><div data-testid="pudo-select-v2" class="css-gpyJyz">${inputMarkup}</div></div></div></div>`
  if (suggestions) {
    const options = records(site,s).slice(0,24).map((row,i) => {
      const words = [row.title,row.author,row.body.slice(0,160)].join(" ")
      return `<div id="suggestion-${i}" role="option" aria-selected="false" data-value="${esc(row.id)}" data-search="${esc(words)}">${esc(row.title)}</div>`
    })
    inputMarkup += `<div id="${esc(suggestions)}" data-suggestions="" role="listbox" aria-label="Suggestions" hidden>${options.join("")}</div>`
  }
  const searchForm = form("search","Search",inputMarkup,"search")
  const search = site.id === "youtube"
    ? `<ytd-masthead role="banner"><yt-searchbox role="search" class="ytSearchboxComponentHost ytSearchboxComponentDesktop ytd-masthead ytSearchboxComponentHostNoSuggestions"><div class="ytSearchboxComponentInputWrapper"><div class="ytSearchboxComponentInputContainer"><div class="ytSearchboxComponentInputBox">${searchForm}</div></div></div></yt-searchbox></ytd-masthead>`
    : site.id === "cloudflare"
      ? '<button type="button" class="search-button" aria-label="Search Cloudflare" data-focus="search" title="Search Cloudflare"><span class="search-placeholder">Search Cloudflare</span></button>' + searchForm : searchForm
  const home = form("search",site.id === "gmail" ? "Inbox" : "Home", hidden("q",""))
  const opener = site.id === "tiktok" ? '<button type="button" role="searchbox" aria-label="Search" data-e2e="nav-search" data-focus="search">Search</button>' : ""
  const nav = `<nav aria-label="Workspace">${opener}${home}${form("messages",site.id === "gmail" ? "All mail" : "Messages")}${form("compose","Compose")}${form("signOut","Sign out")}${form("reset","Reset run")}</nav>`
  const portal = site.id === "wikipedia" && !s.query && s.view === "home"
    ? renderPortal({ actionUrl:url,version:w.version,buttonHtml:buttons.get("search")!.replace("{action}","search").replace("{label}","Search") }) : ""
  const landing = !s.query && s.view === "home"
  const bar = site.id === "google" ? googleLayout(nav,search,form,landing,run)
    : site.id === "taskrabbit" ? taskMarket(nav,search,shortcuts(),landing)
    : site.id === "uber" ? rides(nav,search,landing,localControl)
    : site.id === "instacart" ? groceries(nav,search,landing,s.cart.length,form,s.view === "cart" || s.view === "home")
    : site.id === "craigslist" && landing ? classifiedDirectory(nav,search,supports("post"),form,localControl,esc,run)
    : `<section class="mast">${portal ? "" : heading + search}${nav}</section>${portal}`
  const matches = results(site,s)
  const query = s.query ? `<p role="status">${matches.length || "No"} results for “${esc(s.query)}”</p>` : ""
  const has = (kind: string, id: string) => marked(s, id, kind)
  const all = records(site,s)
  const pick = (id: string) => all.find(r => r.id === id)
  const person = (row: Item) => supports("profile") && row.author !== "You"
    ? button("profile",row.author,row.id) : esc(row.author)
  const toggle = (row: Item, kind: string, label: string, undo: string, target = row.id) =>
    has(kind,target) ? button("un" + kind,undo,row.id) : button(kind,label,row.id)
  const stamp = (row: Item) => `<div class="byline">${person(row)}${row.cents ? `<strong>${money(row.cents)}${site.id === "taskrabbit" ? "/hr" : ""}</strong>` : ""}</div>`
  function media(row: Item) {
    if (!supports("play")) return ""
    const active = playing(s) === row.id
    const audio = site.id === "spotify"
    const id = row.author === "You" ? "solar" : row.id
    const sample = audio
      ? `<audio autoplay muted loop controls aria-label="Local audio preview" src="/media/${id}.ogg"></audio>`
      : `<video autoplay muted loop playsinline aria-label="Local video preview" src="/media/${id}.webm"></video>`
    return `<section class="player" aria-label="Media player">${active
      ? `<span role="status">Now playing · ${esc(row.title)}</span>${button("pause","Pause",row.id)}${sample}`
      : button("play","Play",row.id)}<small>${audio ? "8 second preview · Starts muted" : "15 second preview · No sound"}</small></section>`
  }
  const empty = `<p>No matches. Try another search.</p>`
  const date = input("Date","date","date","2026-12-18")
  const time = input("Start time","time","time","13:00")
  function thumbnail(row: Item) {
    const src = illustration(site,row)
    return src ? `<img class="art" src="${src}" width="480" height="300" alt="${esc(row.title)} preview">` : ""
  }
  if (site.id === "spotify") return shell(music({
    state:s,tracks:all,results:matches,search,home,form,thumbnail,esc,readOnly:Boolean(site.readOnly)
  }))
  function card(row: Item) {
    const thumb = thumbnail(row)
    const price = site.id === "instacart" ? button("addToCart","Add " + row.title,row.id)
      .replace(">Add " + esc(row.title) + "</button>",() => ` aria-label="Add ${esc(row.title)}">+ Add</button>`) : ""
    return `<article>${thumb}${stamp(row)}<h3>${button("selectItem",row.title,row.id)}</h3><p>${esc(row.body)}</p>${price}</article>`
  }

  // spec/index.md, "Story: Exchange messages"
  const chat = conversations(site,s,{esc,form,button})
  function listMail(rows: Item[]) {
    if (site.id === "gmail") return chat.mailbox(rows,empty)
    return `<div class="scroll"><table id="results"><thead><tr><th>From</th><th>Subject</th><th>State</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${esc(r.author)}</td><td>${button("readMessage",r.title,r.id)}</td><td>${has("star",r.id) ? "★ " : ""}${latest(s,r.id,"readMessage") ? "Read" : "Unread"}${has("archive",r.id) ? " · Archived" : ""}</td></tr>`).join("")}</tbody></table></div>${rows.length ? "" : empty}`
  }
  function messages() {
    return `<h2>${site.id === "gmail" ? "All mail" : "Messages"}</h2>${listMail(site.messages)}${chat.direct()}${chat.sent()}`
  }
  function thread() {
    const row = byId(site.messages, s.selected)
    const replies = s.history.filter(e => e.kind === "reply" && e.target === row.id)
    const tools = toggle(row,"star","Star","Unstar") + (has("archive",row.id) ? "Archived" : button("archive","Archive",row.id))
    const history = replies.map(e => `<blockquote><strong>You</strong><p>${esc(e.text)}</p></blockquote>`).join("")
    const reply = form("reply","Reply",textArea("Your reply"),"stack")
    if (site.id === "gmail") return chat.mailThread(row,person(row),button("selectItem","View message details",row.id) + tools,history,reply)
    return `<article><h2>${esc(row.title)}</h2>${stamp(row)}<p>${esc(row.body)}</p>
      <div class="tools">${tools}</div>${history}${reply}</article>`
  }
  function compose() {
    const author = pick(s.selected)?.author ?? site.messages.find(r => r.id === s.selected)?.author
    const options = recipients(site).sort((a,b) => Number(b === author) - Number(a === author))
    if (site.id === "gmail") return chat.draft(options)
    return `<article><h2>New message</h2>${form("writeMessage","Send",select("To","item",options) + input("Subject","detail") + textArea("Message"),"stack")}</article>`
  }

  // spec/index.md, "Story: Participate on a site"
  function profile(row: Item) {
    const subscribe = site.id === "youtube"
    return `<article><span class="eyebrow">${subscribe ? "Channel" : "Profile"}</span><h2>${esc(row.author)}</h2><p>${esc(row.body)}</p>
      <div class="tools">${toggle(row,"follow",subscribe ? "Subscribe" : "Follow",subscribe ? "Unsubscribe" : "Unfollow",row.author)}
      ${has("friend",row.author) ? "Request sent" : button("friend",site.id === "linkedin" ? "Connect" : "Add friend",row.id)}
      ${form("compose","Message")}</div></article>
      <section class="feed">${all.filter(r => r.author === row.author).map(card).join("")}</section>`
  }
  function socialTools(row: Item) {
    const comments = s.history.filter(e => e.kind === "comment" && e.target === row.id)
    const lists = s.history.filter(e => e.kind === "playlist" && e.target === row.id)
    return `<div class="tools">${toggle(row,"like","Like","Unlike")}${toggle(row,"save",site.id === "x" ? "Bookmark" : "Save",site.id === "x" ? "Remove Bookmark" : "Unsave")}
      ${site.id === "craigslist" ? form("compose","Reply to listing") : ""}</div>
      ${lists.map(e => `<p>In playlist · ${esc(e.text)}</p>`).join("")}
      ${form("playlist","Add to playlist",actionId(row.id) + input("Playlist name","text"),"stack")}
      ${form("editArticle","Publish changes",actionId(row.id) + textArea("Edit source", row.body),"stack")}
      ${supports("comment") ? `<h3>${site.id === "wikipedia" ? "Talk" : "Comments"}</h3>` : ""}
      ${comments.map(e => `<blockquote>${esc(e.text)}</blockquote>`).join("")}
      ${form("comment","Comment",actionId(row.id) + textArea("Add a comment"),"stack")}`
  }
  function dns(row: Item) {
    const rows = dnsRecords(s,row.id)
    return `<h3>DNS records</h3><div class="scroll"><table><thead><tr><th>Type</th><th>Name</th><th>Content</th><th>Actions</th></tr></thead>
      <tbody><tr><td>A</td><td>www</td><td>${esc(row.body.split(" · ").at(-1) ?? "")}</td><td>Seed</td></tr>
      ${rows.map(r => `<tr><td>A</td><td>${esc(r.name)}</td><td>${esc(r.address)}</td><td>${button("deleteRecord","Delete record",r.id)}</td></tr>`).join("")}</tbody></table></div>
      ${form("addRecord","Add record",actionId(row.id) + input("Name","text") + input("Demo IPv4 address","detail","text","192.0.2.42"),"stack")}`
  }
  // spec/index.md, "Story: Find and select"
  function calendar() {
    const sorted = [...matches].sort((a,b) => a.body.localeCompare(b.body))
    function monthGrid(month: string) {
      const start = new Date(month + "-01T00:00:00Z")
      const days = new Date(+start)
      days.setUTCMonth(days.getUTCMonth()+1,0)
      const label = start.toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"})
      const weeks = Math.ceil((start.getUTCDay() + days.getUTCDate()) / 7)
      function cell(day: number) {
        if (day < 1 || day > days.getUTCDate()) return '<td role="gridcell" class="outside"></td>'
        const stamp = month + "-" + String(day).padStart(2,"0")
        const entries = sorted.filter(item => item.body.startsWith(stamp + " "))
        return `<td role="gridcell" class="${entries.length ? "booked" : "free"}" aria-label="${stamp}">
          <time datetime="${stamp}">${day}</time>${entries.map(entry => {
            const going = latest(s,entry.id,"respond")?.text
            return `<div data-eventid="${esc(entry.id)}"><time>${esc(entry.body.slice(11,16))}</time>
              ${button("selectItem",entry.title,entry.id)}${going ? `<small>${esc(going)}</small>` : ""}</div>`
          }).join("")}</td>`
      }
      return `<table role="grid" aria-label="${label}"><caption>${label} · local time</caption>
        <thead><tr role="row">${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d => `<th role="columnheader">${d}</th>`).join("")}</tr></thead>
        <tbody>${Array.from({length:weeks},(_,i) => `<tr role="row">${Array.from({length:7},(_,j) => cell(i*7 + j + 1 - start.getUTCDay())).join("")}</tr>`).join("")}</tbody></table>`
    }
    const months = [...new Set(sorted.map(r => r.body.slice(0,7)))]
    const agenda = `<section id="results" aria-label="Schedule">${months.map(monthGrid).join("") || empty}</section>`
    const editor = form("createEvent","Create event",input("Event title","text") + date + time + input("Location","detail"),"stack panel")
      .replace("<form ",'<form id="event-editor" aria-label="Create event" ')
    const filter = (day: string,label: string) => form("search",label,hidden("q",day))
    const dates = [...new Set(sorted.map(r => r.body.slice(0,10)))].map(day => filter(day,day)
      .replace("<button ",`<button aria-label="Events on ${day}" `)).join("")
    return calendarWidget({search,query,agenda,editor,flash,exercise,home,today:filter("2026-12-14","Today"),
      dates:dates ? `<section class="month-preview" aria-label="Dates with events"><h2>Dates with events</h2>${dates}</section>` : "",
      session:form("reset","Reset run") + form("signOut","Sign out"),readOnly:!!site.readOnly})
  }

  // spec/index.md, "Story: Review and confirm"
  function cart() {
    return `<article id="shopping-cart"><h2>Cart (${s.cart.length})</h2>
      ${basket(site,s).map((r,i) => `<div class="line"><span>${esc(r.title)} · ${money(r.cents)}</span>${form("removeFromCart","Remove " + r.title,hidden("position",String(i)))}</div>`).join("")}
      <strong>Subtotal ${money(cartTotal(site,s))}</strong>
      ${s.cart.length ? form("review","Check out",select("Delivery window","slot",windows),"stack") : "<p>Your cart is empty.</p>"}</article>`
  }
  function booking(row: Item) {
    if (site.id === "instacart") return button("addToCart","Add to cart",row.id)
    if (site.id === "uber") return form("review","Review ride",select("Pickup","pickup",routes) + select("Ride type","tier",tiers),"stack")
    if (site.id === "taskrabbit") return form("review","Review booking",date + time + select("Hours","hours",["1","2","3","4"]),"stack")
    return ""
  }
  function summary() {
    const paid = s.view === "receipt"
    const orders = receipts(s)
    const details = paid ? quote(orders.at(-1)!) : JSON.parse(s.pending) as ReturnType<typeof quote>
    const label: Record<string,string> = { instacart:"Place order", uber:"Request ride", taskrabbit:"Confirm booking" }
    const cancelled = !!latest(s,String(orders.length),"cancelBooking")
    return `<article><span class="eyebrow">${paid ? "Receipt #" + orders.length : "Review before confirming"}</span>
      <h2>${esc(details.title)}</h2><p>${esc(details.description)}</p><p>Total <strong>${money(details.total)}</strong></p>
      ${paid ? `<p role="status">${cancelled ? "Booking cancelled" : "Confirmed in this simulation"}</p>${cancelled ? "" : form("cancelBooking","Cancel booking")}`
        : `<div class="tools">${form("checkout",label[site.id])}${form("search","Cancel",hidden("q",""))}</div>`}</article>`
  }
  function detail(row: Item) {
    return `<article class="detail">${playing(s) === row.id ? "" : thumbnail(row)}${stamp(row)}<h2>${esc(row.title)}</h2>${media(row)}<p>${esc(row.body)}</p>
      ${booking(row)}${socialTools(row)}
      ${form("respond","Save response",actionId(row.id) + select("Going?","text",["Yes","No","Maybe"]),"stack")}
      ${latest(s,row.id,"respond")?.text ?? ""}${button("deleteEvent","Delete event",row.id)}</article>`
  }
  // spec/index.md, "Story: Find and select"
  function listings() {
    const rows = matches.map(row => {
      const title = esc(row.title)
      const ref = "listing-" + esc(row.id)
      const contents = `<div class="title">${title}</div><div class="details"><div class="price">${row.cents ? money(row.cents) : ""}</div><div class="location">${esc(row.body.split(" · ")[0])}</div></div>`
      const link = localControl("selectItem",row.title).replace('<button type="submit"',() =>
        `<a href="#${ref}" data-submit="${ref}" aria-label="${title}"`)
        .replace(">" + title + "</button>",() => ">" + contents + "</a>")
      return `<li class="cl-static-search-result" title="${title}">${link}${thumbnail(row)}
        <form id="${ref}" method="post" action="${url}">${hidden("version",w.version)}${hidden("operation","selectItem")}${actionId(row.id)}
          <noscript>${localControl("selectItem",row.title)}</noscript></form></li>`
    })
    return `<div class="cl-content"><ol id="results" class="cl-static-search-results">${rows.join("")}</ol>${rows.length ? "" : empty}</div>`
  }
  function shortcuts() {
    if (site.id === "tiktok") {
      return `<section class="chips" aria-label="Explore categories">${["All","Education","Daily Life","Nature","Science"].map(name => {
        const value = name === "All" ? "" : name
        const text = `<div class="tux-web-canary tux-chip__text-container__btJBnF_v1_8_0 P1-Semibold" data-testid="tux-web-text">${name}</div>`
        const chip = localControl("search",name)
          .replace('<button type="submit"',`<button type="button" class="tux-chip__element__O_AW1u_v1_8_0" data-submit="" aria-pressed="${value === s.query}"`)
          .replace(">" + name + "</button>",() => ">" + text + "</button>")
        return `<form method="post" action="${url}">${hidden("version",w.version)}${hidden("operation","search")}${hidden("q",value)}
          <div data-e2e="explore-category-chip"><div data-testid="tux-web-interaction-container">${chip}</div></div></form>`
      }).join("")}</section>`
    }
    if (site.id === "taskrabbit") {
      const links = landing ? ["Hanging Lights","Holiday Decorating","Tree Setup","Gift Wrapping","Running Errands","Furniture Assembly","Storage","Snow Removal"] : ["Furniture Assembly","Moving","Cleaning"]
      return `<ul class="${landing ? "tr-hero-b__pills" : "pills"}">${links.map((name,i) => {
      const ref = "task-" + i
      const link = localControl("search",name).replace('<button type="submit"',`<a class="tr-hero-b__pill" data-submit="${ref}" href="#${ref}"`).replace("</button>","</a>")
      return `<li>${link}<form id="${ref}" method="post" action="${url}">${hidden("version",w.version)}${hidden("operation","search")}${hidden("q",name)}</form></li>`
    }).join("")}</ul>`
    }
    return ""
  }
  function feed() {
    const composer = site.id === "x"
      ? form("post","Post",input("Title","detail","text","",false) + textArea("New post"),"stack panel").replace("<form ",'<form aria-label="Compose post" ')
      : form("post",site.id === "craigslist" ? "Post listing" : "Post",input("Title","detail") + textArea("What's on your mind?"),"stack panel")
    const body = site.id === "craigslist" ? listings() : site.id === "gmail" ? listMail(matches)
      : `<section class="feed" id="results">${matches.map(card).join("") || empty}</section>`
    return `${site.id === "uber" ? '<h2 class="css-iNiNAL">Destination suggestions</h2>' : `<h2>${site.heading}</h2>`}
      ${site.id === "taskrabbit" && landing ? "" : shortcuts()}${query}${body}${site.id === "craigslist" && composer ? `<section id="post-ad">${composer}</section>` : composer}${site.id === "instacart" && s.cart.length ? cart() : ""}`
  }
  function area() {
    const selected = pick(s.selected)
    switch (s.view) {
      case "item": return selected ? detail(selected) : feed()
      case "profile": return selected ? profile(selected) : feed()
      case "messages": return messages()
      case "thread": return thread()
      case "compose": return compose()
      case "cart": return cart()
      case "review": case "receipt": return summary()
      default: return feed()
    }
  }
  if (site.id === "chase") return shell(billDesk(site,s,{esc,button,form,area,chat,search,query,nav,matches}))
  if (site.id === "tiktok" || site.id === "youtube") {
    const post = form("post","Post",input("Title","detail") + textArea("What's on your mind?"),"stack")
    return shell(videoLayout(site,s,{
      esc,button,form,localControl,hidden,toggle,thumbnail,person,socialTools,media,area,shortcuts,post,all,matches,query,search,nav
    }))
  }
  if (socialSite(site.id)) return shell(social(site,s,{
    esc,button,form,toggle,thumbnail,person,socialTools,area,all,matches,query,search,nav,chat
  }))
  if (site.id === "gcal" && s.view === "home") return documentPage(site.title,run,controls + calendar(),site.id)
  if (site.id === "gmail" || site.id === "gcal") {
    const draft = site.id === "gmail" && s.view === "compose"
    const body = draft ? `<div inert aria-hidden="true">${chat.mailbox(matches,empty)}</div>` : area()
    const overlay = draft ? `<div id="composeModal" class="compose-modal-overlay">${area()}</div>` : ""
    const layout = productivity({site,state:s,matches,search,home,body,overlay,flash,exercise,form,hidden})
    return documentPage(site.title,run,controls + layout,site.id)
  }
  const selected = s.view === "item" ? pick(s.selected) : undefined
  if (site.id === "cloudflare" || (site.id === "wikipedia" && selected)) {
    const session = form("reset","Reset run") + form("signOut","Sign out")
    const shared = {search,home,session,exercise,flash,esc,button}
    if (site.id === "wikipedia" && selected) {
      const initial = byId(site.items,selected.id).body
      const revisions = [initial,...s.history.filter(e => e.target === selected.id && e.kind === "editArticle").map(e => e.text)]
      const body = article({...shared,row:selected,tools:socialTools(selected),topics:all,revisions,
        discussion:supports("comment"),editable:supports("editArticle")})
      return documentPage(site.title,run,body,"wikipedia mediawiki ltr sitedir-ltr action-view skin-vector-2022 skin--responsive skin-vector")
    }
    const body = dnsDocs({...shared,row:selected,zones:matches,query,readOnly:!!site.readOnly,records:selected ? dns(selected) : ""})
    return documentPage(site.title,run,controls + body,site.id)
  }
  const saved = all.filter(r => has("save",r.id))
  const past = receipts(s)
  const activity = `<aside aria-label="Activity"${site.id === "craigslist" ? ' id="cl-saved" tabindex="-1"' : ""}>${saved.length ? `<h3>Saved</h3>${saved.map(r => button("selectItem",r.title,r.id)).join("")}` : ""}
    ${past.length ? `<h3>Activity</h3>${past.map((e,i) => `<p>${esc(quote(e).title)} · ${money(quote(e).total)}${latest(s,String(i+1),"cancelBooking") ? " · Cancelled" : ""}</p>`).join("")}` : ""}</aside>`
  return shell(bar + `<div class="workspace"><section>${area()}</section>${saved.length || past.length ? activity : ""}</div>${site.id === "craigslist" && landing && !saved.length && supports("save") ? '<section class="cl-empty" id="cl-saved" tabindex="-1">No favorites yet. Open a listing and choose Save.</section>' : ""}`)
}
