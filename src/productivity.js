// spec/index.md, "Story: Find and select"
const workspaceMenu = document.getElementById("menuToggle")
workspaceMenu?.addEventListener("click",() => {
  const sidebar = document.getElementById("sidebar")
  sidebar.hidden = !sidebar.hidden
  workspaceMenu.setAttribute("aria-expanded", String(!sidebar.hidden))
})
const closeMailSearch = document.querySelector(".search-row .close-button")
closeMailSearch?.addEventListener("click",() => {
  const field = closeMailSearch.form.querySelector('#searchInput[type="search"]')
  field.value = ""
  field.dispatchEvent(new Event("input",{bubbles:true}))
  field.focus()
})
