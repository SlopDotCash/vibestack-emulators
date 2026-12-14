import type { Item, Site } from "./catalog.ts"
import { balance, byId, latest, money, quote, receipts, type Workspace } from "./workspace.ts"

type BillControls = {
  esc(value: string): string
  button(action: string, label: string, item: string): string
  form(action: string, label: string, fields?: string, style?: string): string
  area(): string
  chat: { sent(): string }
  search: string
  query: string
  nav: string
  matches: Item[]
}

const drawings = {
  power:"M17 3 6 17h8l-1 10 11-15h-8Z",
  fiber:"M3 11q12-11 24 0M7 16q8-8 16 0M11 21q4-4 8 0M15 25v.3",
  water:"M15 3Q5 15 6 19a9 9 0 0 0 18 0Q25 15 15 3ZM10 18q0 4 4 5",
  desk:"M6 26V4h18v22l-4-3-5 3-5-3ZM11 10h8m-8 5h5",
  note:"M3 6h24v18H3zM3 7l12 10L27 7"
}

function glyph(id: string) {
  const shape = id === "power" || id === "water" || id === "fiber" || id === "note" ? id : "desk"
  return `<span class="bill-icon ${shape}"><svg viewBox="0 0 30 30" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2"><path d="${drawings[shape]}"/></svg></span>`
}

// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Review and confirm"
export function billDesk(site: Site, state: Workspace["state"], c: BillControls) {
  const {esc,button,form} = c
  const orders = receipts(state)
  const scheduled = (item: Item) => orders.find(entry => entry.target === item.id)
  const remaining = site.items.filter(item => !scheduled(item))
  const total = remaining.reduce((sum,item) => sum + item.cents,0)
  const identify = (html: string, id: string) => html.replace("<button ",() => `<button id="${esc(id)}" `)
  const home = (name: string, id: string) => identify(form("search",name,'<input type="hidden" name="q" value="">'),id)
  const search = c.search.replace('<input type="text"', '<input id="payee-search-input-box" type="text"')

  function bill(item: Item) {
    const entry = scheduled(item)
    const status = entry ? `<span class="scheduled">Scheduled</span>` : ""
    const open = identify(button("selectItem",item.title,item.id),"payee-accordion-" + item.id)
    return `<li>${glyph(item.id)}<div>${open}<p>${esc(item.body)}</p></div><div class="bill-amount">${money(item.cents)}${status}</div></li>`
  }

  function bills() {
    return `<section aria-labelledby="due-title"><h2 id="due-title">December bills</h2>
      <p>Choose a fictional bill to review its date and amount.</p>
      ${c.query}<div id="paybills-accordion-wrap"><ul id="results">${c.matches.map(bill).join("")}</ul>
      ${c.matches.length ? "" : "<p>No matching bills. Try a different payee.</p>"}</div></section>`
  }

  function schedule(item: Item) {
    const entry = scheduled(item)
    const amount = `<dl><div><dt>Bill amount</dt><dd id="amount_${esc(item.id)}">${money(item.cents)}</dd></div></dl>`
    const date = `<label>Date<input name="date" id="sendOn_${esc(item.id)}" type="date" required min="2026-12-14" value="2026-12-18"></label>`
    const action = entry ? `<p role="status">Payment scheduled · ${esc(quote(entry).description)}</p>`
      : identify(form("review","Review payment",date,"stack"),"paybills-next-btn")
    return `<section class="chbp-payee-form">${glyph(item.id)}<h2>${esc(item.title)}</h2><p>${esc(item.body)}</p>${amount}${action}</section>`
  }

  function summary() {
    const paid = state.view === "receipt"
    const invoice = paid ? quote(orders.at(-1)!) : JSON.parse(state.pending) as ReturnType<typeof quote>
    const controls = paid ? home("Done","close-confirmation-btn")
      : `<div class="chbp-review-actions">${identify(form("checkout","Schedule payment"),"schedule-payment-btn")}
        ${identify(button("selectItem","Change date",state.selected),"verify-back-btn")}${home("Cancel","verify-cancel-all-btn")}</div>`
    return `<section class="${paid ? "chbp-confirm-wrap" : "chbp-review-wrap"}">
      <h2>${paid ? "Receipt #" + orders.length : "Review payment"}</h2>
      ${paid ? '<p role="status">Payment scheduled in this simulation.</p>' : '<p id="verify-payment-count">1 practice payment. Check the details before confirming.</p>'}
      <dl class="${paid ? "chbp-confirm-detail-grid" : "chbp-review-grid"}">
        <div><dt>Payee</dt><dd>${esc(invoice.title)}</dd></div>
        <div><dt>Source and date</dt><dd>${esc(invoice.description)}</dd></div>
        <div><dt>Amount</dt><dd id="verify-total-amount">${money(invoice.total)}</dd></div>
      </dl>${controls}</section>`
  }

  // spec/index.md, "Story: Exchange messages"
  function messages() {
    return `<section aria-label="Demo inbox"><h2>Messages</h2><p>These messages stay in this practice run. Use fictional details only.</p>
      <ul>${site.messages.map(item => `<li>${glyph("note")}<div>${button("readMessage",item.title,item.id)}
        <p>${esc(item.author)}</p></div><small>${latest(state,item.id,"readMessage") ? "Read" : "Unread"}</small></li>`).join("")}</ul>
      ${c.chat.sent()}</section>`
  }

  function view() {
    if (state.view === "messages") return messages()
    if (state.view === "thread" || state.view === "compose")
      return `<section class="demo-note"><p>Use fictional details only. Nothing is sent outside this run.</p>${c.area()}</section>`
    if (state.view === "item") return schedule(byId(site.items,state.selected))
    if (state.view === "review" || state.view === "receipt") return summary()
    return bills()
  }

  const activity = orders.map((entry,index) => {
    const item = quote(entry)
    return `<li><div><strong>${esc(item.title)}</strong><p>${esc(item.description)} · Receipt #${index + 1}</p></div><b>${money(item.total)}</b></li>`
  }).reverse().join("")
  const skip = `<div class="foundation_theme cpo_light_semantic_theme"><div class="sc-d7d7e3cb-0 cKJAcg">
    <a href="#practice-bills" class="lnvp3221vfdbab1 yr1870d1vfdbab0 wmlgtr01vfdbab5 i9bsq6a1vfdbab3 b9jg6a71vfdbab7 p1ri28c1d6nc7e0 sc-bfab4226-0 emqwLN">Skip to main content</a>
  </div></div>`
  const shortcut = `<ul class="sc-bf5a55d1-4 jjaBcm" role="menubar" aria-label="Practice tools">
    <li role="none"><a role="menuitem" type="link" href="#payee-search-input-box" aria-label="Search"
      class="lnvp3221vfdbab1 yr1870d1vfdbab0 wmlgtr01vfdbab5 i9bsq6a1vfdbab3 b9jg6a71vfdbab7 p1ri28c1d6nc7e0 xpins-click chaseanalytics-track-link sc-bf5a55d1-2 fASFND">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
    </a></li></ul>`
  return `<div class="billdesk">${skip}
    <header>${glyph("desk")}<h1>Billworld</h1><span>Practice only</span>${c.nav}</header>
    <div class="demo-banner"><strong>Bill payment simulation</strong><span>Fictional bills and messages. No real money moves.</span>${shortcut}</div>
    <div class="bill-tools">${home("Pay bills","tab-schedule-payment")}<a id="tab-payment-activity" href="#payment-activity">Payment activity</a>${search}</div>
    <div class="bill-layout"><div class="bill-main" id="practice-bills" tabindex="-1">${view()}</div>
      <aside aria-label="Practice ledger"><div class="bill-balance"><span>Available demo balance</span><strong id="activity-available-balance">${money(balance(state))}</strong>
        <div>${remaining.length} ${remaining.length === 1 ? "bill" : "bills"} left <b>${money(total)}</b></div></div>
        <section id="payment-activity" tabindex="-1"><h2>Payment activity</h2>
        ${activity ? `<ul>${activity}</ul>` : "<p>No payments scheduled in this run.</p>"}</section></aside>
    </div></div>`
}
