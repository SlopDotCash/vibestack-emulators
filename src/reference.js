// spec/index.md, "Story: Find and select"
const dnsMenu = document.querySelector("#desktop-sidebar nav")
if (dnsMenu) {
  const filter = dnsMenu.querySelector("input")
  const links = [...dnsMenu.querySelectorAll("li")]
  filter.addEventListener("input", () => {
    const term = filter.value.trim().toLowerCase()
    for (const link of links) link.hidden = !link.textContent.toLowerCase().includes(term)
    dnsMenu.querySelector("[role=status]").hidden = links.some(link => !link.hidden)
  })

  const trigger = document.querySelector('cfdocs-search > button[aria-controls="docs-search"]')
  const dialog = document.getElementById("docs-search")
  const input = dialog.querySelector("input")
  const status = dialog.querySelector("[role=status]")
  const results = [...dialog.querySelectorAll("li a")].map(link => {
    const section = document.getElementById(link.hash.slice(1))
    const prose = section.querySelectorAll("h2, p:not([role]), summary, code")
    const text = [link.textContent,...Array.from(prose,node => node.textContent)].join(" ").toLowerCase()
    link.addEventListener("click",() => {
      dialog.close()
      section.tabIndex = -1
      section.focus()
    })
    return {link,text}
  })
  function findDocs() {
    const terms = input.value.trim().toLowerCase().split(/\s+/)
    const matches = results.filter(({link,text}) => {
      link.parentElement.hidden = !terms.every(term => text.includes(term))
      return !link.parentElement.hidden
    })
    status.textContent = matches.length ? matches.length + (matches.length === 1 ? " section" : " sections") : "No matching documentation"
    return matches.map(({link}) => link)
  }
  function openDocs() {
    if (dialog.open) return
    input.value = ""
    findDocs()
    dialog.showModal()
    input.focus()
  }
  trigger.addEventListener("click",openDocs)
  dialog.querySelector("button").addEventListener("click",() => dialog.close())
  input.addEventListener("input",findDocs)
  document.addEventListener("keydown",event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault()
      openDocs()
    }
  })
  dialog.addEventListener("keydown",event => {
    if (event.isComposing) return
    if (event.key === "Escape") {
      event.preventDefault()
      dialog.close()
    }
    if (event.key === "Enter" && event.target === input) {
      event.preventDefault()
      findDocs()[0]?.click()
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const options = [input,...findDocs()]
      const step = event.key === "ArrowDown" ? 1 : -1
      options[(options.indexOf(event.target) + step + options.length) % options.length].focus()
    }
  })
}
