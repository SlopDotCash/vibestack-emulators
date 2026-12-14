import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

type Graphic = { key: string, file: string, sha256: string }
const base = new URL("../emulators/controls/",import.meta.url)
const icons = new Map<string,string>()
const files = JSON.parse(readFileSync(new URL("index.json",base),"utf8")) as Graphic[]
for (const {key,file,sha256} of files) {
  if (!/^[a-z]+-[0-9]+\.svg$/.test(file) || icons.has(key)) throw new Error("Invalid graphic entry.")
  const svg = readFileSync(new URL(file,base),"utf8")
  if (createHash("sha256").update(svg).digest("hex") !== sha256 || /<\/?(?!svg\b|path\b|g\b|rect\b|circle\b|title\b|ellipse\b|polygon\b|line\b|polyline\b)[a-z]|\s(?:on\w+|src|href|style|xlink:href)=|url\(/i.test(svg))
    throw new Error("Unexpected content in " + file)
  icons.set(key,svg)
}

export function graphic(key: string) {
  const svg = icons.get(key)
  if (!svg) throw new Error("Missing graphic " + key)
  return svg
}

type Form = (action: string,label: string,fields?: string,style?: string) => string
type Control = (action: string,label: string) => string

// spec/index.md, "Story: Find and select"
export function searchIcon(button: string, name: string) {
  const symbol = name === "youtube-find" ? `<span class="ytIconWrapperHost"><span class="yt-icon-shape ytSpecIconShapeHost"><div>${graphic(name)}</div></span></span>` : graphic(name)
  return button.replace("Search</button>",() => `<span class="only-at">Search</span>${symbol}</button>`)
}

export function googleControls(input: string, control: string, select: string) {
  const icon = searchIcon(control.slice(0,control.indexOf("<input")),"google-find")
  const submit = control.slice(control.indexOf("<input"))
  const lucky = select.replace('<button type="submit"',`<input id="gbqfbb" class="RNmpXc" type="submit" role="button" tabindex="0" value="I'm Feeling Lucky" name="btnI" aria-label="I'm Feeling Lucky" data-first-match=""`)
    .replace("Lucky</button>","")
  const tools = `<div class="dRYYxd"><div class="ywK6Rd">
    <div class="fzj3ad" role="button" tabindex="0" data-local-dialog="voice" aria-label="Search by voice">${graphic("google-voice")}</div>
    <div class="etxtjc" role="button" tabindex="0" data-local-dialog="lens" aria-label="Search by image">${graphic("google-image")}</div>
    </div></div>`
  const query = input.replace('<div class="SDkEP">',() => `<div class="SDkEP"><span class="Ty0Rrc z1asCe">${icon}</span>`)
    .replace("</textarea></div>",() => "</textarea></div>" + tools)
  return `<div class="A8SBwf">${query}<div class="FPdoLc T14B5e"><center>${submit}${lucky}</center></div></div>`
}

export function googleLayout(nav: string, search: string, form: Form, home: boolean, run: string) {
  const dialog = (id: string,title: string,words: string,note: string) =>
    `<dialog id="${id}" aria-label="${title}"><h2>${title}</h2><p>${note}</p>
      <button type="button" data-example="${words}">Use “${words}”</button>
      <button type="button" data-close-dialog="">Cancel</button></dialog>`
  const go = form("selectItem","Open first matching result",'<input type="hidden" name="item">',"first-hit")
  const brand = `<h1 id="sI1XGe" class="acUsEb lGdWHf L2xtTc sI1XGe"><span class="naW5gc uZekje">${graphic("google")}</span></h1>`
  const top = `<div class="acUsEb Qi40Vc CoM3Df" role="navigation">
    <a href="/guide?run=${run}" class="w5hRs">About</a>
    <a href="/sites/gmail/?run=${run}" class="gb_X">Gmail</a>${nav}</div>`
  return `<section class="mast plsC5e RqyYHe ${home ? "google-landing" : "google-results"}">
    ${top}${brand}${search}<div hidden>${go}</div></section>
    ${dialog("voice","Search by voice","Lantern Observatory","Practice with a sample transcript. The microphone stays off.")}
    ${dialog("lens","Search by image","Solar System","Practice with the planets example. No file is uploaded.")}`
}

type Section = { node:number, icon:string, title:string, heading:string, links:string[][] }
type Directory = { source:string, areas:string[], nearby:string[], sections:Section[][] }
const directory: Directory = JSON.parse(readFileSync(new URL("../research/classified-directory.json",import.meta.url),"utf8"))

// spec/index.md, "Story: Find and select"
export function classifiedDirectory(nav: string, search: string, post: boolean, form: Form, control: Control, esc:(s:string)=>string, run:string) {
  const holder = form("search","Browse",'<input type="hidden" name="q">')
    .replace("<form ",'<form id="cl-browse" hidden ').replace(control("search","Browse"),"")
  const labels:Record<string,string> = {bikes:"bicycle",furniture:"desk",sporting:"camp", "apts / housing":"housing", "cars + trucks":"autos",
    "software / qa / dba":"software", "food / bev / hosp":"coffee", "farm + garden":"garden", "arts + crafts":"prints", "photo + video":"photo",
    "cds / dvd / vhs":"records", "marketing / pr / ad":"marketing", "event":"events", "creative":"design", "lessons":"classes"}
  function link(name:string,query=name,cls="cl-app-anchor text-only",body='<span class="label">'+esc(name)+'</span>') {
    return control("search",name)
      .replace('<button type="submit"',() => `<a tabindex="0"${cls ? ' class="'+esc(cls)+'"' : ""} href="#results" data-submit="cl-browse" data-query="${esc(query)}"`)
      .replace(">"+esc(name)+"</button>",() => ">"+body+"</a>")
  }
  function group({node,icon,title,heading,links}: Section) {
    const intro = link(title,title,heading,`<span class="emoji">${esc(icon)}</span><span class="label">${esc(title)}</span>`)
    const columns = links.map(items => '<div class="column">'+items.map(text => link(text,labels[text] ?? text)).join("")+'</div>')
    return `<div class="cl-link-table" data-section="${node}">${intro}<div class="link-container">${columns.join("")}</div></div>`
  }
  const index = directory.sections.map((sections,i) => `<div class="${["left","center","right"][i]}">${sections.map(group).join("")}</div>`).join("")
  function region(name:string,cls:string,query:string) {
    const content = cls.includes("cl-goto-location-picker")
      ? '<span aria-hidden="true" class="icon icom-"></span><span class="label">'+esc(name)+'</span>'
      : '<span>'+esc(name)+'</span>'
    return control("search",name).replace('<button type="submit"',() => `<button tabindex="0" class="bd-button ${cls}" type="button" form="cl-browse" data-query="${query}" data-submit="cl-browse"`)
      .replace(">"+name+"</button>",() => `>${content}</button>`)
  }
  function ribbon(text:string,cls:string,glyph:string,target:string) {
    return `<a tabindex="0" class="cl-thumb-anchor cl-goto-${cls} unicode-icon" href="#${target}"${target === "post-ad" ? ' data-focus="listing"' : ""}>
      <div><span aria-hidden="true" class="icon icom-" data-icon="${glyph}"></span><span class="cl-label">${text}</span></div></a>`
  }
  const mast = `<div class="cl-homepage-top-banner"><div><div class="location">
    ${region("SF bay area","cl-goto-location-picker link-like","")}
    <div class="cl-subareas">${directory.areas.map(id => region(id,"text-only cl-subarea-button",esc(id))).join("")}</div>
    </div><div class="action-buttons">
    ${post ? ribbon("faves","favorites","⭐","cl-saved")+ribbon("post","post","✍","post-ad") : ""}
    ${ribbon("acct","account","👤","cl-account")}</div></div></div>`
  const days = Array.from({length:5},(_,week) => {
    const cells = Array.from({length:7},(_,i) => {
      const day = week*7+i+13
      const number = day > 31 ? day-31 : day
      const label = (day > 31 ? "Jan " : "Dec ")+number
      const item = link("Events on "+label,label,"",String(number)).replace("<a ",`<a aria-label="Events on ${label}" `)
      return day === 13 ? '<td class="disabled">13</td>' : `<td${day === 14 ? ' class="today"' : ""}>${item}</td>`
    })
    return '<tr class="week">'+cells.join("")+'</tr>'
  })
  const calendar = `<div class="calendar">${link("event calendar","events")}<div>
    <table class="cl-date-picker" aria-label="Events in December 2026 and January 2027"><tbody>
    <tr class="day-header">${[..."SMTWTFS"].map(d=>"<th>"+d+"</th>").join("")}</tr>${days.join("")}</tbody></table></div></div>`
  return `<div class="cl-desktop-homepage mast">
    <div class="content">
      <div class="left">
        <div class="logo-post-group">
          <div class="cl-goto-home" role="heading" aria-level="1"><span aria-hidden="true" class="icon icom-">☮</span> craigslist</div>
          ${post ? '<a tabindex="0" class="cl-app-anchor cl-goto-post" data-focus="listing" href="#post-ad"><span class="icon icom-" aria-hidden="true">✎</span><span class="label">post an ad</span></a>' : '<p>Read-only research</p>'}
        </div>${search}${calendar}
        <div class="link-group-1"><a href="/guide?run=${run}#websites">help, faq</a>
          <a href="/guide?run=${run}#qa">simulation details</a><a href="/references?run=${run}&amp;site=craigslist">about craigslist</a></div>
        <div id="cl-account" tabindex="-1">${nav}</div>
      </div>
      <div class="center">${mast}<div class="categories cl-groups">${index}</div></div>
      <div class="right"><div class="language-picker bd-combo-box static bd-vStat-valid">
        <div class="bd-posit-box"><button tabindex="0" type="button" class="bd-button en" popovertarget="cl-language"><span class="label">english</span></button></div>
        <span class="icon icom- arrow bd-arrow-down" aria-hidden="true"></span>
        <div id="cl-language" popover>English is the available language for this practice run.</div>
      </div><div class="cl-link-expando-group expanded">
        <button tabindex="0" type="button" class="bd-button text-only" aria-expanded="true" aria-controls="nearby"><span>nearby cl</span></button>
        <div class="list" id="nearby">${directory.nearby.map(name=>link(name)).join("")}</div></div>
      </div>
    </div>${holder}</div>`
}
