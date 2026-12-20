"use strict";

const $ = id => document.getElementById(id);
const api = window.TELEGLASS_API;
const tabs = [...$("tabs").querySelectorAll('[role="tab"]')];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const storageKey = "telegramfunc.glass.v1";
const example = "https://t.me/telegram/100";
const link = $("link");
const result = $("result");
let active, controller, loadTimer, toastTimer;

function canonical(value) {
  const text = String(value).trim();
  if (/[\s\\\x00-\x1f\x7f]/.test(text) || text.length > 512) return null;
  const parts = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(?:s\/)?([A-Za-z][A-Za-z_0-9]{2,31})\/([0-9]{1,10})\/?(?:[?#].*)?$/i.exec(text);
  if (!parts || !+parts[2] || +parts[2] > 2147483647) return null;
  const channel = parts[1].toLowerCase();
  if (/^(joinchat|share|login|proxy|socks|addlist|confirmphone|invoice|boost|giftcode|iv|addstickers)$/.test(channel)) return null;
  return "https://t.me/" + channel + "/" + Number(parts[2]);
}

function restore() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  const list = key => Array.isArray(saved?.[key]) ? saved[key].filter(
    row => row && typeof row.url === "string" && row.url === canonical(row.url) &&
      Number.isFinite(row.time) && typeof row.title === "string"
  ).slice(0, 200) : [];
  return {
    dark: saved?.dark === true, motion: saved?.motion !== false,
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
  dock.pick(tabs.indexOf(tab));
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
  for (const key of ["dark", "motion", "lensMotion", "remember", "instant"]) $(key).checked = state[key];
  $("tabs").classList.toggle("motion", state.lensMotion);
  document.body.classList.toggle("dark", state.dark);
  document.body.classList.toggle("floating", state.motion);
  $("theme").querySelector("use").setAttribute("href", state.dark ? "#sun" : "#moon");
  $("theme").title = state.dark ? "Осветлить фон" : "Затемнить фон";
  $("theme").setAttribute("aria-label", $("theme").title);
}
prefs();
$("theme").onclick = () => { state.dark = !state.dark; prefs(); persist(); };
document.querySelectorAll(".options input").forEach(input => {
  input.onchange = () => { state[input.id] = input.checked; prefs(); persist(); };
});

$("mode").textContent = api ? "Сервер Python" : "Виджет Telegram";
$("explain").textContent = api ?
  "Сервер читает открытый счётчик Telegram. Результат может быть округлён и хранится в кэше до минуты." :
  "Сайт открывает официальный виджет Telegram. Счётчик находится внизу поста рядом со значком глаза, если он доступен. Для длинного поста прокрутите окно вниз.";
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
  const url = canonical(link.value);
  if (!url) {
    const closed = /(?:t|telegram)\.me\/(?:c\/|\+|joinchat\/)/i.test(link.value);
    error(closed ? "Ссылка закрытая. Выберите пост из открытого канала." :
      "Введите ссылку на пост, например t.me/telegram/100.");
    return;
  }
  link.value = url;
  link.blur();
  sync();
  openPost(url);
}
link.oninput = sync;
link.addEventListener("paste", () => {
  if (state.instant) setTimeout(() => { if (link.value && !result.open) submit(); }, 0);
});
$("form").onsubmit = event => { event.preventDefault(); submit(); };
$("clear").onclick = e => { e.preventDefault(); link.value = ""; sync(); link.focus(); };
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
    btn.onclick = () => openPost(row.url);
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
function showWidget(url) {
  const frame = node("iframe");
  frame.title = "Виджет Telegram";
  frame.id = "telegram";
  frame.dataset.follow = "true";
  frame.referrerPolicy = "no-referrer";
  frame.height = "385";
  frame.src = url + "?embed=1&dark=1&userpic=0";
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

async function openPost(url) {
  if (result.open || canonical(url) !== url) return;
  const current = active = {url, time:Date.now(), title:"@" + url.split("/")[3]};
  $("postTitle").textContent = active.title;
  $("original").href = url;
  $("save").disabled = false;
  $("preview").replaceChildren();
  $("loading").hidden = false;
  updateBookmark();
  result.showModal();
  result.scrollTop = 0;
  if (!api) return showWidget(url);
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
    showWidget(url);
    $("preview").prepend(node("p", "Сервер недоступен. Открыт виджет Telegram."));
  } finally { clearTimeout(timer); }
}
result.addEventListener("close", () => {
  clearTimeout(loadTimer);
  controller?.abort();
  active = null;
  $("preview").replaceChildren();
  for (const key of ["history", "favorites"]) if (!$(key).hidden) renderList(key);
});

// Pointer handling and the visible press state never depend on the optical engine.
const dock = setupTabs($("tabs"), $("lens"));
function setupTabs(bar, lens) {
  let index = 0, x = 0, target = 0, speed = 0, lift = 0, liftSpeed = 0;
  let step, inset, pointer, frame, last, releaseTimer, since, ignoreClickUntil = 0;
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  const nearest = pos => clamp(Math.round(pos / step), 0, tabs.length - 1);
  const held = () => bar.hasAttribute("data-lift");
  function paint() {
    const direction = reduced.matches ? 0 : Math.min(Math.abs(speed) / (step * 14), 1);
    const grow = state.lensMotion ? lift : (held() ? .35 : 0);
    const sx = 1 + grow * .22 + direction * .19;
    const sy = 1 + grow * .39 - direction * .1;
    lens.style.transform = "translate3d(" + x + "px,0,0) scale(" + sx + "," + sy + ")";
    const under = nearest(x);
    tabs.forEach((t, i) => t.toggleAttribute("data-under", i === under));
  }
  function tick(now) {
    frame = 0;
    const to = held() ? 1 : 0;
    // Integrate in short steps so a dropped frame cannot throw the lens off the bar.
    let remaining = last ? Math.min(.05, (now - last) / 1000) : 1/60;
    last = now;
    while (remaining > 0) {
      const dt = Math.min(remaining, 1/120);
      const follow = pointer?.moved;
      // Reduced motion still gives direct feedback, without stretching or overshoot.
      const damping = reduced.matches ? 36 : 26;
      speed += ((target - x) * (follow ? 1450 : 315) - speed * (follow ? 66 : damping)) * dt;
      x += speed * dt;
      liftSpeed += ((to - lift) * 530 - liftSpeed * (reduced.matches ? 47 : 31)) * dt;
      lift += liftSpeed * dt;
      remaining -= dt;
    }
    if (!state.lensMotion || (Math.abs(target-x) < .1 && Math.abs(speed) < 2 &&
        Math.abs(to-lift) < .002 && Math.abs(liftSpeed) < .03)) {
      x = target; lift = to; speed = liftSpeed = last = 0;
    } else frame = requestAnimationFrame(tick);
    paint();
  }
  function move(pos) {
    target = pos;
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function rise() {
    clearTimeout(releaseTimer);
    since = performance.now();
    bar.setAttribute("data-lift", "");
  }
  function lower(cancel = false) {
    clearTimeout(releaseTimer);
    const delay = cancel ? 0 : Math.max(0, (state.lensMotion ? 340 : 160) - (performance.now() - since));
    releaseTimer = setTimeout(() => {
      bar.removeAttribute("data-lift");
      move(index * step);
    }, delay);
  }
  function pick(next) {
    if (!held()) rise();
    index = next;
    move(index * step);
    lower();
  }
  function resize() {
    inset = parseFloat(getComputedStyle(bar).paddingLeft);
    step = (bar.clientWidth - 2 * inset) / tabs.length;
    if (!step) return;
    x = target = index * step;
    speed = 0;
    paint();
  }
  resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(bar);
  else window.addEventListener("resize", resize);
  function local(e) {
    return e.clientX - bar.getBoundingClientRect().left - inset - step / 2;
  }
  bar.addEventListener("pointerdown", e => {
    if (pointer || e.button !== 0 || !e.isPrimary) return;
    const at = local(e), origin = nearest(at);
    pointer = {id:e.pointerId, at, origin, moved:false};
    try { bar.setPointerCapture(e.pointerId); } catch {}
    rise();
    move(origin * step);
  });
  window.addEventListener("pointermove", e => {
    if (e.pointerId !== pointer?.id) return;
    const offset = local(e) - pointer.at;
    if (Math.abs(offset) > 3) pointer.moved = true;
    if (pointer.moved) move(clamp(pointer.origin * step + offset, -3, step * (tabs.length - 1) + 3));
  }, {passive:true});
  function finish(e, cancel) {
    if (!pointer || (e && e.pointerId !== pointer.id)) return;
    const p = pointer;
    pointer = null;
    ignoreClickUntil = performance.now() + 450;
    if (cancel) {
      move(index * step);
      lower(true);
      return;
    }
    const dest = p.moved ? nearest(local(e)) : p.origin;
    activate(tabs[dest]);
    if (bar.contains(document.activeElement)) tabs[dest].focus({preventScroll:true});
  }
  window.addEventListener("pointerup", e => finish(e, false));
  window.addEventListener("pointercancel", e => finish(e, true));
  bar.addEventListener("lostpointercapture", e => finish(e, true));
  window.addEventListener("blur", () => finish(null, true));
  bar.addEventListener("contextmenu", e => e.preventDefault());
  bar.addEventListener("click", e => {
    // A synthetic click follows a pointer release on some mobile browsers.
    if (e.detail && performance.now() < ignoreClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  bar.addEventListener("keydown", e => {
    const delta = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-1, ArrowDown:1}[e.key];
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length-1 :
      delta ? (tabs.indexOf(document.activeElement) + delta + tabs.length) % tabs.length : -1;
    if (next < 0) return;
    e.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  });
  return {pick};
}

// Refract the lake separately through the resting bar and the raised lens.
// The CSS rim, clear centre and spring also work without SVG filters or WebGL.
if (window.LiquidGlass?.glass) {
  try {
    const glass = window.LiquidGlass.glass;
    glass($("rail"), {type:"panel", tone:"dark", profile:"bowl", blur:8, bezel:16,
      depth:17, shine:.58, side:.35, tint:"rgba(5,20,49,.55)"});
    glass($("optics"), {type:"panel", tone:"dark", profile:"ring", bezel:16, depth:6,
      gap:0, blur:0, rainbow:2.6, zoom:1.14, shine:.62, side:.28, tint:"transparent"});
  } catch (err) {
    console.warn("Используется упрощённое преломление стекла.", err);
  }
}
