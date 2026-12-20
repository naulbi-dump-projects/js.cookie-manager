// Presentation only. This module has no browser-extension API dependencies.
export function createStatus(region, timers = globalThis) {
  let timer;
  return (message, kind = "default") => {
    timers.clearTimeout(timer);
    region.dataset.kind = kind;
    region.textContent = message;
    region.scrollTop = 0;
    timer = timers.setTimeout(() => {
      region.textContent = "";
      delete region.dataset.kind;
    }, kind === "error" ? 10000 : 4000);
  };
}

export function bindChoiceMenu(root, trigger, menu, choose) {
  const items = Array.from(menu.querySelectorAll('[role="menuitemradio"]'));
  const isOpen = () => trigger.getAttribute("aria-expanded") === "true";

  function close(restoreFocus = false) {
    if (!isOpen()) return;
    root.classList.remove("dropdown--open");
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus();
  }

  function open(item) {
    if (!item) return;
    root.classList.add("dropdown--open");
    trigger.setAttribute("aria-expanded", "true");
    item.focus();
  }

  trigger.addEventListener("click", () => {
    if (isOpen()) close(true);
    else open(items.find(item => item.getAttribute("aria-checked") === "true") ?? items[0]);
  });
  trigger.addEventListener("keydown", event => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open(event.key === "ArrowDown" ? items[0] : items[items.length - 1]);
  });
  menu.addEventListener("click", event => {
    const item = event.target.closest('[role="menuitemradio"]');
    if (!items.includes(item)) return;
    choose(item);
    close(true);
  });
  menu.addEventListener("keydown", event => {
    const index = items.indexOf(event.target);
    if (index < 0) return;
    switch (event.key) {
      case "ArrowDown": items[(index + 1) % items.length].focus(); break;
      case "ArrowUp": items[(index + items.length - 1) % items.length].focus(); break;
      case "Home": items[0].focus(); break;
      case "End": items[items.length - 1].focus(); break;
      case "Enter":
      case " ": items[index].click(); break;
      case "Escape": close(true); break;
      default: return;
    }
    event.preventDefault();
  });
  root.addEventListener("focusout", event => {
    if (!root.contains(event.relatedTarget)) close();
  });
  root.ownerDocument.addEventListener("click", event => {
    if (!root.contains(event.target)) close();
  });
}
