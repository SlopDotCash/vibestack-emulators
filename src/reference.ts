import type { Item } from "./catalog.ts"

type Shared = {
  search: string, home: string, session: string, exercise: string, flash: string,
  esc(text: string): string, button(action: string, label: string, id: string): string
}

const tabs = (id: string, links: string[][]) =>
  `<div class="vector-menu vector-menu-tabs mw-portlet" id="${id}"><div class="vector-menu-content"><ul class="vector-menu-content-list">
    ${links.map(([key,label,target],i) => `<li class="${i ? "" : "selected "}mw-list-item vector-tab-noicon" id="ca-${key}"><a href="#${target}"><span>${label}</span></a></li>`).join("")}
  </ul></div></div>`

function choices(title: string, key: string, entries: string[][], checked: string) {
  const root = "skin-client-pref-" + key
  return `<fieldset><legend>${title}</legend>${entries.map(([value,label]) => {
    const id = root + "-value-" + value
    return `<div class="cdx-radio"><input class="cdx-radio__input" id="${id}" name="${root}-group" type="radio" value="${value}"${value === checked ? " checked" : ""}>
      <label class="cdx-label" for="${id}">${label}</label></div>`
  }).join("")}</fieldset>`
}

const appearance = `<nav class="vector-appearance-landmark" aria-label="Appearance">
  <div class="vector-appearance vector-pinnable-element" id="vector-appearance">
    <details open><summary>Appearance</summary>
      ${choices("Text","vector-feature-custom-font-size",[["0","Small"],["1","Standard"],["2","Large"]],"1")}
      ${choices("Width","vector-feature-limited-width",[["1","Standard"],["0","Wide"]],"1")}
      ${choices("Color","skin-theme",[["os","Automatic"],["day","Light"],["night","Dark"]],"day")}
    </details>
  </div></nav>`

const planets = [
  ["Mercury",44,3,"#a9a49d"],["Venus",75,5,"#f9da96"],["Earth",104,6,"#5aade0"],
  ["Mars",132,4,"#d6895f"],["Jupiter",178,20,"#e7c5a5"],["Saturn",233,16,"#e3c894"],
  ["Uranus",277,9,"#a9d7e2"],["Neptune",310,8,"#5f88cc"]
] as const

const diagram = `<svg viewBox="0 0 330 184" role="img" aria-label="The Sun and eight planets, not to scale">
  <rect width="330" height="184" fill="#080b14"/>
  <g font-family="Arial,sans-serif" fill="#eef3ff">
    <text x="12" y="21" font-size="15">Solar System</text>
    <circle cx="-34" cy="98" r="60" fill="#ffba56"/><circle cx="-36" cy="98" r="58" fill="#ffe69b"/>
    ${planets.map(([name,x,r,color],i) => `<g>
      <path d="M${x} 98V${i%2 ? 140 : 56}" stroke="#788090" stroke-width=".75"/>
      <text x="${x}" y="${i%2 ? 152 : 50}" text-anchor="middle" font-size="8.5">${name}</text>
      <circle cx="${x}" cy="98" r="${r}" fill="${color}"/>
      ${name === "Saturn" ? '<ellipse cx="233" cy="98" rx="27" ry="6" fill="none" stroke="#c1b291" stroke-width="3" transform="rotate(-22 233 98)"/>' : ""}
    </g>`).join("")}
  </g></svg>`

type Article = Shared & {
  row: Item, tools: string, revisions: string[], topics: Item[], discussion: boolean, editable: boolean
}

// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Participate on a site"
export function article({row,tools,revisions,topics,discussion,editable,search,home,session,exercise,flash,esc,button}: Article) {
  const title = esc(row.title)
  const menus = [["nstab-main","Article","mw-content-text"]]
  if (discussion) menus.push(["talk","Talk","talk"])
  const views = [["view","Read","mw-content-text"],["viewsource","View source","source"],["history","View history","history"]]
  const contents = [["content","(Top)"],["overview","Overview"],["see-also","See also"],["source","Source"],["history","Page history"]]
  if (discussion) contents.push(["talk","Talk"])
  const links = contents.map(([id,label]) => `<li class="vector-toc-list-item"><a class="vector-toc-link" href="#${id}">${label}</a></li>`).join("")
  const source = editable ? "" : `<pre>${esc(row.body)}</pre>`
  const history = revisions.map(text => `<li>${esc(text)}</li>`).join("")
  const table = `<table class="infobox" id="mwEQ"><caption class="infobox-title">${title}</caption><tbody>
    ${row.id === "solar" ? `<tr><td colspan="2">${diagram}The Sun and its eight planets. Sizes and distances are illustrative.</td></tr>` : ""}
    <tr><th scope="row">Topic</th><td>${esc(row.author)}</td></tr>
    <tr><th scope="row">Revisions</th><td><a href="#history">${revisions.length}</a></td></tr>
  </tbody></table>`
  return `<div class="vector-header-container">
    <header class="vector-header mw-header no-font-mode-scale">
      <div class="vector-header-start">
        <nav class="vector-main-menu-landmark" aria-label="Site">
          <div class="vector-dropdown vector-main-menu-dropdown" id="vector-main-menu-dropdown" title="Main menu">
            <input class="vector-dropdown-checkbox" type="checkbox" aria-label="Main menu" id="vector-main-menu-dropdown-checkbox">
            <label class="vector-dropdown-label cdx-button" for="vector-main-menu-dropdown-checkbox" aria-hidden="true">☰</label>
            <div class="vector-dropdown-content"><ul>${links}</ul></div>
          </div></nav>
        <a class="mw-logo" href="#content"><span class="mw-logo-container"><span class="mw-logo-wordmark">Wikipedia</span>
          <span class="mw-logo-tagline">The Free Encyclopedia</span></span></a>
      </div>
      <div class="vector-header-end">
        <div class="vector-search-box-vue vector-search-box-collapses" id="p-search" role="search">
          <div class="vector-typeahead-search-container"><div class="cdx-typeahead-search cdx-typeahead-search--show-thumbnail cdx-typeahead-search--auto-expand-width">${search}</div></div>
        </div>
        <nav class="vector-user-links vector-user-links-wide" aria-label="Personal tools">${home}${session}</nav>
      </div>
    </header>
  </div>
  <div class="mw-page-container-inner">
    <div class="vector-column-start">
      <nav class="mw-table-of-contents-container vector-toc-landmark" id="mw-panel-toc" aria-label="Contents">
        <div id="vector-toc-pinned-container" class="vector-pinned-container">
          <div id="vector-toc" class="vector-toc vector-pinnable-element">
            <details open><summary>Contents</summary><ul class="vector-toc-list">${links}</ul></details>
          </div>
        </div>
      </nav>${exercise}
    </div>
    <div class="mw-content-container">
      <main class="mw-body" id="content">${flash}
        <header class="mw-body-header vector-page-titlebar no-font-mode-scale">
          <h1 class="firstHeading mw-first-heading" id="firstHeading"><span class="mw-page-title-main">${title}</span></h1>
        </header>
        <div class="vector-page-toolbar"><div class="vector-page-toolbar-container">
          <div id="left-navigation"><nav aria-label="Namespaces">${tabs("p-associated-pages",menus)}</nav></div>
          <div id="right-navigation"><nav aria-label="Views">${tabs("p-views",views)}</nav></div>
        </div></div>
        <div class="vector-body ve-init-mw-desktopArticleTarget-targetContainer" id="bodyContent">
          <div class="vector-body-before-content"><div class="noprint" id="siteSub">From Wikipedia, the free encyclopedia</div></div>
          <div class="mw-body-content" id="mw-content-text">
            <div class="mw-content-ltr mw-parser-output">
              <section id="overview">
                <div class="hatnote navigation-not-searchable" role="note">Local practice article. See <a href="#history">page history</a> for changes in this run.</div>
                ${table}<p>${esc(row.body)}</p>
                <h2 id="see-also">See also</h2>
                <ul>${topics.filter(t => t.id !== row.id).map(t => `<li>${button("selectItem",t.title,t.id)}</li>`).join("")}</ul>
              </section>
              <section id="source"><h2>Source</h2>${source}${tools.replace("<h3>Talk</h3>",'<h2 id="talk">Talk</h2>')}</section>
              <section id="history"><h2>Page history</h2><ol>${history}</ol></section>
            </div>
          </div>
        </div>
      </main>
    </div>
    <div class="vector-column-end">${appearance}</div>
  </div>`
}

type Dns = Shared & {
  row?: Item, zones: Item[], query: string, records: string, readOnly: boolean
}

// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Participate on a site"
export function dnsDocs({row,zones,query,records,readOnly,search,home,session,exercise,flash,esc,button}: Dns) {
  const sections = [["overview","Overview"],["dns-records",row ? "DNS records" : "Websites"],["reference","Reference"],["faq","FAQ"]]
  const links = sections.map(([id,label]) => `<li><a href="#${id}">${label}</a></li>`).join("")
  const title = row ? esc(row.title) : "Cloudflare DNS"
  const body = row ? records : `<h2>Websites</h2>${query}
    ${zones.length ? `<div class="scroll"><table aria-label="Websites">
      <thead><tr><th>Website</th><th>Status</th><th>www</th></tr></thead>
      <tbody>${zones.map(zone => `<tr><td>${button("selectItem",zone.title,zone.id)}</td><td><span class="zone-state">${esc(zone.author)}</span></td><td>${esc(zone.body.split(" · ").at(-1) ?? "")}</td></tr>`).join("")}</tbody>
    </table></div>` : "<p>No websites found. Try lantern or harbor.</p>"}`
  const hint = row ? `Records for <strong>${title}</strong> only affect this local workspace.` : "Choose a practice website to inspect its DNS records."
  return `<div class="cf-reference">
    <a class="skip-dns" href="#main-content">Skip to content</a>
    <header class="border-border sticky top-0 z-30 border-b">
      <div class="relative mx-auto flex h-14 items-center justify-between px-4 lg:px-6">
        <a class="cf-logo" href="#main-content" aria-label="Cloudflare Docs">
          <svg viewBox="0 0 44 20" width="44" height="20" role="img" aria-label="Cloudflare"><path fill="#ff600e" d="M0 20a7 7 0 0 1 6-7 6 6 0 0 1 8-6 11 11 0 0 1 21 6l-3 3H12l18 1-1 3Z"/><path fill="#ff991d" d="M32 20l2-4 3-6a10 10 0 0 1 7 10Z"/></svg>
          <strong>Cloudflare</strong><span>Docs</span>
        </a>
        <nav aria-label="Sections"><a href="#dns-records">${row ? "DNS records" : "Websites"}</a><a href="#reference">Reference</a></nav>
        <cfdocs-search id="search">
          <button type="button" class="search-button" aria-label="Search" aria-haspopup="dialog" aria-controls="docs-search" aria-keyshortcuts="Control+K Meta+K">
            <span class="search-placeholder">Search docs</span><kbd>Ctrl K</kbd>
          </button>
          <dialog id="docs-search" aria-labelledby="docs-title">
            <div><h2 id="docs-title">Search documentation</h2><button type="button" aria-label="Close search">Esc</button></div>
            <input type="search" aria-label="Search documentation" placeholder="Search DNS documentation" maxlength="120" autocomplete="off">
            <p role="status" aria-live="polite"></p><ul>${links}</ul>
          </dialog>
          <div class="zone-search" role="group" aria-label="Website search">${search}</div>
        </cfdocs-search>
        <nav aria-label="Practice account">${session}</nav>
      </div>
    </header>
    <div class="cf-doc-layout">
      <aside class="border-border relative sticky top-14" id="desktop-sidebar"><div class="flex-1">
        <nav class="flex-1 pb-12 max-lg:pb-8" aria-label="DNS">
          <div class="bg-background"><a href="#overview"><span>DNS</span></a></div>
          <input type="search" aria-label="Filter navigation" placeholder="Filter sidebar">
          <ul>${links}</ul><p role="status" hidden>No sections found</p>
        </nav>${exercise}
      </div></aside>
      <main class="min-w-0 flex-1" id="main-content"><div class="mx-auto px-4 pt-6 pb-12 lg:px-6">
        <nav class="min-w-0 text-xs font-medium pb-2" aria-label="Breadcrumb">${home}<span>/</span><a href="#overview">DNS</a></nav>
        <div id="_top">${flash}
          <div class="mt-6 flex flex-wrap items-center gap-3"><h1 class="text-foreground mb-0 leading-tight">${title}</h1></div>
          <nav class="not-prose" aria-label="Page actions">
            <a href="#dns-records">${row ? "Manage DNS" : "View websites"}</a><a href="#reference">API</a><a href="#faq">Help</a>
          </nav>
          <article class="docs-content max-w-none"><section id="overview"><p>${hint}</p>${readOnly ? "<p>Read-only research</p>" : ""}</section>
            <section id="dns-records">${body}</section>
            <section id="reference"><h2>Reference</h2>
              <p>An A record maps a host name to an IPv4 address. The practice zones use <code>.test</code> domains and addresses from <code>192.0.2.1</code> to <code>192.0.2.254</code>.</p>
              <code class="cf-endpoint">GET /client/v4/zones${row ? "/" + esc(row.id) + "/dns_records" : ""}</code>
            </section>
            <section id="faq"><h2>FAQ</h2><details><summary>Can I change the www record?</summary><p>The initial www record stays in place. You can remove records you added in this run.</p></details></section>
          </article>
        </div>
      </div></main>
      <aside class="sticky top-14 cf-toc"><div class="toc-container"><h2 id="nb-on-this-page">On this page</h2>
        <nav aria-labelledby="nb-on-this-page"><ul>${links}</ul></nav></div></aside>
    </div>
  </div>`
}
