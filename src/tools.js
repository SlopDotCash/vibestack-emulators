// spec/index.md, "Story: Find and select"
function localSearchTools(event) {
  if (!(event.target instanceof Element) || event.defaultPrevented) return
  if (event.type === "keydown" && (!["Enter"," "].includes(event.key) || event.repeat ||
      !event.target.matches("[data-local-dialog]"))) return
  const regions = event.target.closest('button[aria-controls="nearby"]')
  if (regions) {
    const list = document.getElementById("nearby")
    list.hidden = !list.hidden
    regions.setAttribute("aria-expanded", String(!list.hidden))
    regions.closest(".cl-link-expando-group").classList.toggle("expanded",!list.hidden)
    return
  }
  const trigger = event.target.closest("[data-local-dialog]")
  if (trigger) {
    event.preventDefault()
    document.getElementById(trigger.dataset.localDialog)?.showModal()
    return
  }
  if (event.target.closest('[data-focus="listing"]')) {
    const title = document.querySelector("#post-ad input[name=detail]")
    if (title) {
      event.preventDefault()
      title.focus()
    }
    return
  }
  if (event.target.closest("[data-close-dialog]")) {
    event.target.closest("dialog")?.close()
    return
  }
  const query = document.querySelector("form.search textarea.gLFyf")
  if (!query) return
  const example = event.target.closest("[data-example]")
  if (example) {
    example.closest("dialog")?.close()
    query.value = example.dataset.example
    query.focus()
    query.dispatchEvent(new Event("input",{bubbles:true}))
  }
  if (event.target.closest("[data-first-match]")) {
    event.preventDefault()
    const terms = query.value.toLowerCase().trim().split(/\s+/)
    const candidate = Array.from(query.form.querySelectorAll("[data-search][data-value]")).find(node =>
      terms.every(term => node.dataset.search.toLowerCase().includes(term)))
    const form = document.querySelector("form.first-hit")
    if (!candidate || !form) return query.form.requestSubmit()
    form.elements.namedItem("item").value = candidate.dataset.value
    form.requestSubmit()
  }
}
document.addEventListener("click",localSearchTools)
document.addEventListener("keydown",localSearchTools)
