"use strict";

const $ = id => document.getElementById(id);
const api = window.TELEGLASS_API;
const tabs = [...$("tabs").querySelectorAll('[role="tab"]')];
const storageKey = "telegramfunc.glass.v1";
const example = "https://t.me/telegram/100";
const link = $("link");
const result = $("result");
let active, controller, loadTimer, toastTimer;

// Every post goes through the same fixed Python function, including an
// example or a saved item. User input is a function argument, never source.
let engine, sequence = 0, typingTimer;
const postAddress = /^https:\/\/t\.me\/[a-z][a-z0-9_]{2,31}\/[1-9][0-9]{0,9}$/;
async function loadParser() {
  const [{loadMicroPython}, source] = await Promise.all([
    import("./vendor/micropython/micropython.js"),
    fetch("python/bot.py?v=5").then(r => {
      if (!r.ok) throw new Error("Missing post parser");
      return r.text();
    })
  ]);
  const mp = await loadMicroPython({
    url:new URL("vendor/micropython/micropython.wasm", document.baseURI).href
  });
  mp.runPython(source);
  const prepare = mp.globals.get("prepare_post");
  return input => JSON.parse(prepare(input));
}
function parser() {
  if (!engine) engine = loadParser().catch(err => { engine = null; throw err; });
  return engine;
}

function restore() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  const list = key => Array.isArray(saved?.[key]) ? saved[key].filter(
    row => row && typeof row.url === "string" && postAddress.test(row.url) &&
      Number.isFinite(row.time) && typeof row.title === "string"
  ).slice(0, 200) : [];
  return {
    dark: saved?.dark === true, mountains: saved?.mountains === true, motion: saved?.motion !== false,
    lensMotion: saved?.lensMotion !== false,
    remember: saved?.remember !== false, instant: saved?.instant !== false,
    history: list("history"), favorites: list("favorites")
  };
}
const state = restore();
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { notify("Браузер не разрешил сохранить изменения."); }
}
function notify(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").hidden = true, 2700);
}
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const el = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#" + name);
  el.setAttribute("aria-hidden", "true");
  el.append(use);
  return el;
}

function activate(tab) {
  sequence++;
  clearTimeout(typingTimer);
  $("submit").removeAttribute("aria-busy");
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  }
  const section = tab.getAttribute("aria-controls");
  if (["favorites", "history"].includes(section)) renderList(section);
  window.scrollTo(0, 0);
}
for (const tab of tabs) tab.addEventListener("click", () => activate(tab));
$("brand").onclick = () => tabs[0].click();
function prefs() {
  for (const key of ["dark", "mountains", "motion", "lensMotion", "remember", "instant"]) $(key).checked = state[key];
  document.documentElement.dataset.glassMotion = state.lensMotion ? "on" : "off";
  document.body.classList.toggle("dark", state.dark);
  document.body.classList.toggle("floating", state.motion);
  const background = state.mountains ? "lake.webp" : "dusk.svg";
  const paper = $("wallpaper");
  if (paper.getAttribute("src") !== background) {
    paper.onload = () => window.LiquidGlass?.glass.get($("tabs"))?.refresh();
    paper.src = background;
  }
  document.body.classList.toggle("mountains", state.mountains);
}
prefs();
document.querySelectorAll(".options input").forEach(input => {
  input.onchange = () => { state[input.id] = input.checked; prefs(); persist(); };
});

$("mode").textContent = "Python в браузере";
$("explain").textContent = api ?
  "Сервер читает открытый счётчик Telegram. Результат может быть округлён и хранится в кэше до минуты." :
  "Python в браузере проверяет ссылку и определяет номер поста. Виджет Telegram показывает публикацию и доступный счётчик рядом со значком глаза.";
$("faq").onclick = $("about").onclick = () => $("helpbox").showModal();
for (const btn of document.querySelectorAll(".dismiss")) btn.onclick = () => btn.closest("dialog").close();
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", e => {
    if (e.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
  });
}
function sync() {
  $("clear").hidden = !link.value;
  $("clipboard").hidden = !!link.value;
  $("submit").removeAttribute("aria-busy");
  $("error").hidden = true;
  link.removeAttribute("aria-invalid");
}
function error(message, invalid = true) {
  $("error").textContent = message;
  $("error").hidden = false;
  if (invalid) link.setAttribute("aria-invalid", "true");
  link.focus();
}
function submit() {
  openPost(link.value);
}
// Some mobile keyboards report a paste as insertText instead of insertFromPaste.
let pasted = false;
link.addEventListener("paste", () => {
  pasted = true;
  setTimeout(() => { pasted = false; }, 0);
});
link.addEventListener("input", event => {
  sequence++;
  clearTimeout(typingTimer);
  sync();
  if (!state.instant || event.isComposing || !link.value || event.inputType?.startsWith("delete")) return;
  const paste = pasted || event.inputType === "insertFromPaste";
  pasted = false;
  // Wait for a manually typed numeric ID to be complete. Do not interrupt
  // typing with an error before the user has finished.
  if (paste || /\/[0-9]+\/?(?:[?#]\S*)?$/.test(link.value.trim())) {
    typingTimer = setTimeout(() => openPost(link.value, !paste), paste ? 0 : 1050);
  }
});
$("form").onsubmit = event => { event.preventDefault(); submit(); };
$("clear").onclick = () => {
  sequence++;
  clearTimeout(typingTimer);
  link.value = "";
  sync();
  link.focus();
};
$("clipboard").onclick = async e => {
  e.preventDefault();
  try {
    const value = (await navigator.clipboard.readText()).trim();
    if (!value) return error("Буфер обмена пуст. Скопируйте ссылку в Telegram.", false);
    link.value = value;
    sync();
    if (state.instant) submit();
    else link.focus();
  } catch { error("Вставьте ссылку вручную через меню поля или Ctrl + V.", false); }
};
$("demo").onclick = $("example").onclick = () => {
  $("helpbox").close();
  tabs[0].click();
  link.value = example;
  submit();
};
sync();

function renderList(key) {
  const box = $(key).querySelector(".list");
  box.replaceChildren();
  const recent = key === "history";
  if (recent) $("erase").hidden = state.history.length === 0;
  if (!state[key].length) {
    const empty = node("div", "", "empty");
    const btn = node("button", "На главную");
    btn.onclick = () => { tabs[0].click(); link.focus(); };
    empty.append(icon(recent ? "clock" : "mark"),
      node("strong", recent ? "История пуста" : "Пока нет закладок"),
      node("p", recent ? (state.remember ? "Здесь появятся ссылки, которые вы откроете." :
        "Сохранение истории выключено в настройках.") :
        "Откройте пост и нажмите на значок закладки рядом с названием."), btn);
    box.append(empty);
  }
  for (const row of state[key]) {
    const line = node("div", "", "entry");
    const btn = node("button", "", "item");
    const text = node("span", row.title);
    const when = new Date(row.time).toLocaleString("ru", {day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
    text.append(node("small", "Пост №" + row.url.split("/").pop() + " · " + when));
    btn.append(node("span", row.url.split("/")[3][0].toUpperCase()), text);
    btn.onclick = () => openPost(row.url, false, true);
    const remove = node("button", "", "round");
    remove.setAttribute("aria-label", "Удалить " + row.title);
    remove.append(icon(recent ? "close" : "trash"));
    remove.onclick = () => {
      state[key] = state[key].filter(item => item.url !== row.url);
      persist();
      renderList(key);
    };
    line.append(btn, remove);
    box.append(line);
  }
}
$("erase").onclick = () => $("confirm").showModal();
$("eraseYes").onclick = () => {
  state.history = [];
  persist();
  $("confirm").close();
  renderList("history");
};
function updateBookmark() {
  const saved = state.favorites.some(row => row.url === active.url);
  $("save").setAttribute("aria-pressed", String(saved));
  $("save").setAttribute("aria-label", saved ? "Убрать из избранного" : "Добавить в избранное");
}
$("save").onclick = () => {
  if (state.favorites.some(row => row.url === active.url)) {
    state.favorites = state.favorites.filter(row => row.url !== active.url);
  } else {
    if (state.favorites.length >= 200) {
      $("save").title = "Лимит в 200 закладок. Удалите одну из старых.";
      $("preview").prepend(node("p", $("save").title, "warning"));
      return;
    }
    state.favorites.unshift({...active});
  }
  updateBookmark();
  persist();
};
function record() {
  if (!state.remember) return;
  state.history = [active, ...state.history.filter(row => row.url !== active.url)].slice(0, 40);
  persist();
}

function showData(data) {
  const preview = $("preview");
  active.title = data.title;
  $("postTitle").textContent = data.title;
  const stat = node("div", "", "stat");
  if (data.views) stat.append(icon("eye"), node("b", data.views), " просмотров");
  else stat.append("Счётчик скрыт или недоступен");
  const date = data.published ? new Date(data.published).toLocaleDateString("ru", {dateStyle:"long"}) : "";
  preview.append(node("small", "@" + data.channel + " · №" + data.post + (date ? " · " + date : "")), stat);
  if (data.text) preview.append(node("p", data.text));
  preview.append(node("small", "Проверено в " + new Date(data.checked).toLocaleTimeString("ru"), "stamp"));
  record();
}
function showWidget(widget) {
  const frame = node("iframe");
  frame.title = "Виджет Telegram";
  frame.id = "telegram";
  frame.dataset.follow = "true";
  frame.referrerPolicy = "no-referrer";
  frame.height = "385";
  frame.src = widget;
  $("preview").replaceChildren(frame);
  const stopFollowing = () => delete frame.dataset.follow;
  const listener = new AbortController();
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    $("preview").addEventListener(event, stopFollowing, {passive:true, signal:listener.signal});
  }
  result.addEventListener("close", () => listener.abort(), {once:true});
  frame.addEventListener("load", () => {
    if (!frame.isConnected) return;
    $("loading").hidden = true;
    record();
  }, {once:true});
  loadTimer = setTimeout(() => {
    if (frame.isConnected && !$("loading").hidden) {
      $("loading").hidden = true;
      $("preview").prepend(node("p", "Виджет загружается дольше обычного. Попробуйте открыть пост в Telegram.", "warning"));
    }
  }, 12000);
}
window.addEventListener("message", e => {
  const frame = $("telegram");
  if (e.origin !== "https://t.me" || !frame || e.source !== frame.contentWindow) return;
  try {
    const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
    if (data.event === "resize" && Number.isFinite(+data.height)) {
      frame.height = String(Math.max(80, Math.min(+data.height + 2, 7000)));
      // The eye and counter are at the foot of the official widget.
      if (frame.dataset.follow) requestAnimationFrame(() => {
        if (frame.isConnected) $("preview").scrollTop = $("preview").scrollHeight;
      });
    }
  } catch {}
});

async function openPost(input, quiet = false, saved = false) {
  clearTimeout(typingTimer);
  if (result.open) return;
  const run = ++sequence;
  let data;
  $("submit").setAttribute("aria-busy", "true");
  try {
    const prepare = await parser();
    if (run !== sequence) return;
    data = prepare(input);
    if (data.error) {
      if (!quiet) saved ? notify(data.error) : error(data.error);
      return;
    }
    if (data.runtime !== "micropython" || !postAddress.test(data.url) ||
        data.widget !== data.url + "?embed=1&dark=1&userpic=0") {
      throw new Error("Unexpected post result");
    }
  } catch (err) {
    if (run !== sequence) return;
    console.warn("Ошибка запуска MicroPython", err);
    const message = "Не удалось запустить Python. Проверьте соединение и обновите страницу.";
    if (saved) notify(message);
    else error(message, false);
    return;
  } finally {
    if (run === sequence) $("submit").removeAttribute("aria-busy");
  }
  const {url, widget} = data;
  if (!saved) {
    link.value = url;
    link.blur();
    sync();
  }
  const current = active = {url, time:Date.now(), title:"@" + data.channel};
  $("postTitle").textContent = data.title;
  result.dataset.processor = data.runtime;
  $("original").href = url;
  $("save").disabled = false;
  $("preview").replaceChildren();
  $("loading").hidden = false;
  updateBookmark();
  result.showModal();
  result.scrollTop = 0;
  if (!api) return showWidget(widget);
  const req = controller = new AbortController();
  const timer = setTimeout(() => req.abort(), 73000);
  try {
    const r = await fetch(api + "/api/post", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({url}), signal:req.signal, referrerPolicy:"no-referrer"});
    const data = await r.json();
    if (!result.open || current !== active) return;
    $("loading").hidden = true;
    if (!r.ok || data.error) {
      $("preview").append(node("p", data.error || "Сервер не смог обработать пост.", "warning"));
      $("save").disabled = true;
      return;
    }
    showData(data);
  } catch {
    if (!result.open || current !== active) return;
    showWidget(widget);
    $("preview").prepend(node("p", "Сервер недоступен. Открыт виджет Telegram."));
  } finally { clearTimeout(timer); }
}
result.addEventListener("close", () => {
  clearTimeout(loadTimer);
  controller?.abort();
  active = null;
  $("preview").replaceChildren();
  delete result.dataset.processor;
  for (const key of ["history", "favorites"]) if (!$(key).hidden) renderList(key);
});

// Use millkivey/liquid-glass Tabs and Loupe for the complete interaction.
// The actual tabs, their icons and the wallpaper are the inputs for refraction.
const bar = $("tabs");
if (window.LiquidGlass?.glass) {
  window.LiquidGlass.glass(bar, {
    type: "tabs",
    source: "#wallpaper",
    drop: {kind: "loupe", fine: 1.5}
  });
} else {
  // No imitation lens when the library is missing. Keep keyboard navigation.
  bar.addEventListener("keydown", event => {
    const dir = {ArrowLeft:-1, ArrowRight:1}[event.key];
    if (!dir) return;
    event.preventDefault();
    const next = tabs[(tabs.indexOf(document.activeElement) + dir + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
}
