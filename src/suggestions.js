// spec/index.md, "Story: Find and select"
function attachSuggestions(list) {
  const input = list.closest("form,[data-pickup]")?.querySelector("[aria-controls]")
  if (!input || input.getAttribute("aria-controls") !== list.id) return
  const options = Array.from(list.querySelectorAll('[role="option"]'))
  const taskSearch = input.id === "home-search-bar" ? input.form.querySelector('button[data-testid="searchButton"]') : null
  let active
  function highlight(option) {
    if (active) active.setAttribute("aria-selected","false")
    if (option) {
      option.setAttribute("aria-selected","true")
      input.setAttribute("aria-activedescendant",option.id)
      option.scrollIntoView({block:"nearest"})
    } else input.removeAttribute("aria-activedescendant")
    active = option
  }
  function close() {
    list.hidden = true
    input.setAttribute("aria-expanded","false")
    highlight()
  }
  function matches() {
    const query = input.value.toLowerCase().trim().split(/\s+/)
    const shown = []
    for (const option of options) {
      const value = option.dataset.search.toLowerCase()
      option.hidden = shown.length === (taskSearch ? 10 : 6) || !query.every(term => value.includes(term))
      if (!option.hidden) shown.push(option)
    }
    highlight()
    list.hidden = !shown.length
    input.setAttribute("aria-expanded",String(!list.hidden))
    return shown
  }
  function choose(option) {
    input.value = option.textContent
    input.focus()
    input.dispatchEvent(new Event("input",{bubbles:true}))
    input.dispatchEvent(new Event("change",{bubbles:true}))
    close()
  }
  if (taskSearch) {
    input.addEventListener("focus",() => {
      if (!input.value.trim()) matches()
    })
    taskSearch.addEventListener("click",() => {
      if (taskSearch.type === "button") input.focus()
    })
  }
  input.addEventListener("input",() => {
    const query = input.value.trim()
    if (taskSearch) taskSearch.type = query ? "submit" : "button"
    if (query) matches()
    else close()
  })
  input.addEventListener("blur",event => {
    if (!(event.relatedTarget?.matches("input[type=submit]") && event.relatedTarget.form === input.form)) close()
  })
  list.addEventListener("mousedown",event => event.preventDefault())
  list.addEventListener("click",event => {
    const option = event.target.closest('[role="option"]')
    if (option && !option.hidden && !list.hidden) choose(option)
  })
  input.addEventListener("keydown",event => {
    if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
    const {key} = event
    if (key === "Enter" && active && !list.hidden) {
      event.preventDefault()
      event.stopPropagation()
      choose(active)
    } else if (key === "Enter" && taskSearch?.type === "button") {
      event.preventDefault()
      matches()
    } else if (key === "Escape" && !list.hidden) {
      event.preventDefault()
      close()
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      const shown = list.hidden ? matches() : options.filter(o => !o.hidden)
      if (!shown.length) return
      event.preventDefault()
      const i = shown.indexOf(active)
      const next = key === "ArrowDown" ? i + 1 : i === -1 ? shown.length - 1 : i - 1
      highlight(shown[(next + shown.length) % shown.length])
    }
  })
}
for (const list of document.querySelectorAll("[data-suggestions]")) attachSuggestions(list)
