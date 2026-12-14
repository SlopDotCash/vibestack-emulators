// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Exchange messages"
// spec/index.md, "Story: Participate on a site"
function activateControl(event) {
  if (!(event.target instanceof Element)) return
  if (event.type === "keydown" && event.key === "Enter" && !event.shiftKey && !event.isComposing && event.target.matches("textarea.gLFyf")) {
    event.preventDefault()
    event.target.form.requestSubmit()
    return
  }
  if (event.type === "click" && event.target.closest('[data-focus="search"]')) {
    document.querySelector('form[role="search"] input[name=q]')?.focus()
    return
  }
  const element = event.target.closest("[data-submit][data-story][data-quint]")
  if (!element) return
  if (event.type === "keydown" && (![" ", "Enter"].includes(event.key) || event.repeat || element.tagName !== "DIV")) return
  const identity = element.getAttribute("data-submit")
  const form = identity ? document.getElementById(identity) : element.closest("form")
  if (!(form instanceof HTMLFormElement) || form.method !== "post" || form.action !== location.href.split("#")[0]) return
  if (identity === "cl-browse" && element.hasAttribute("data-query"))
    form.elements.namedItem("q").value = element.dataset.query
  event.preventDefault()
  form.requestSubmit()
}
document.addEventListener("click",activateControl)
document.addEventListener("keydown",activateControl)

const recipient = document.querySelector("#composeTo")
const chip = document.querySelector("#recipient-chip")
if (recipient && chip) {
  function clear() {
    chip.replaceChildren()
    recipient.name = "item"
    recipient.required = true
  }
  function choose() {
    const typed = recipient.value.trim().toLowerCase()
    if (!typed) return
    clear()
    const local = [...recipient.list.options].find(o => o.value === typed || o.label.toLowerCase() === typed)
    if (!local) return
    const badge = document.createElement("span")
    badge.dataset.hovercardId = local.value
    badge.textContent = local.value
    const item = document.createElement("input")
    item.type = "hidden"
    item.name = "item"
    item.value = local.value
    const remove = document.createElement("button")
    remove.type = "button"
    remove.setAttribute("aria-label","Remove " + local.value)
    remove.textContent = "×"
    remove.addEventListener("click",() => {
      clear()
      recipient.focus()
    })
    chip.append(badge,item,remove)
    recipient.value = ""
    recipient.removeAttribute("name")
    recipient.required = false
  }
  recipient.addEventListener("input",clear)
  recipient.addEventListener("blur",choose)
  recipient.addEventListener("keydown",event => {
    if (event.isComposing) return
    if (event.key === "Enter") {
      event.preventDefault()
      choose()
    }
    if (event.key === "Backspace" && !recipient.value) clear()
  })
}

document.addEventListener("submit",event => {
  const form = event.target
  if (!(form instanceof HTMLFormElement)) return
  const editor = form.querySelector('[contenteditable="true"][aria-label="Message Body"]')
  if (editor) form.querySelector('input[type="hidden"][name="text"]').value = editor.innerText
})
document.addEventListener("keydown",event => {
  if (!event.ctrlKey || event.key !== "Enter" || !(event.target instanceof Element)) return
  const editor = event.target.closest('[contenteditable="true"][aria-label="Message Body"]')
  if (!editor || event.repeat) return
  event.preventDefault()
  editor.closest("form")?.requestSubmit()
})
