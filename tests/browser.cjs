// Run against a local static build. The CI test never contacts Telegram.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");

async function checkLoupe(page, width, engine, reduced) {
  const bar = page.locator("#tabs");
  // A previous tap can still be settling. Measure from a stationary bar.
  const settled = () => page.waitForFunction(() => !document.querySelector("#tabs").hasAttribute("data-lg-live"));
  await settled();
  const home = await page.locator("#nav-home").boundingBox();
  const last = await page.locator("#nav-settings").boundingBox();
  const x = home.x + home.width/2, y = home.y + home.height/2;
  const end = last.x + last.width/2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(h => {
    const lens = document.querySelector("#tabs > .lg-drop");
    return lens && lens.getBoundingClientRect().height > h * 1.2 &&
      Number(getComputedStyle(document.querySelector("#tabs > .lg-top")).opacity) > .8;
  }, home.height);
  await page.waitForTimeout(450);
  const rect = async () => page.locator("#tabs > .lg-drop").boundingBox();
  const lifted = await rect();
  assert.equal(await bar.getAttribute("data-lg-live"), "");
  const optics = await bar.evaluate(el => {
    const tabs = window.LiquidGlass.glass.get(el);
    const lens = tabs.drop;
    return {
      engine: tabs.way, kind: lens.o.kind, profile: lens.o.profile,
      active: lens.lifted, seen:lens.seen, labelLayers:lens.inks.length,
      fullBezel: lens.now.ring === lens.now.o.bezel,
      filter: lens.bent.style.backdropFilter,
      displacement:Number(lens.now?.lens?.bent?.getAttribute("scale") || 0),
      shader: Boolean(lens.lit), labels: Boolean(lens.stamp)
    };
  });
  console.log(engine, width, reduced, JSON.stringify(optics));
  assert.equal(optics.kind, "loupe");
  assert.equal(optics.profile, "ring");
  assert(optics.active && optics.seen && optics.fullBezel);
  assert.equal(optics.labelLayers, 1, "Avoid a hard inner cut between label layers");
  if (optics.engine === "live") {
    assert.match(optics.filter, /url\(/);
    assert(optics.displacement > 0, "The loupe must apply its displacement map");
  } else if (optics.engine === "copy") {
    assert(optics.shader && optics.labels, "WebGL must draw the labels through the lens");
  }
  // Drag only in X. Hold long enough for velocity and acceleration to
  // decay. The glass should retain tension until the finger releases.
  const waitHeld = async () => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForFunction(() => !window.LiquidGlass.glass.get(document.querySelector("#tabs")).drop.busy);
    return rect();
  };
  const checkStretch = async (position, direction, threshold) => {
    await page.mouse.move(position, y, {steps:12});
    const current = await waitHeld();
    const ratio = current.width / lifted.width;
    console.log("Held", engine, width, direction, ratio.toFixed(3), (current.height / lifted.height).toFixed(3));
    assert(ratio > threshold && ratio < 1.4, "Unexpected " + direction + " stretch " + ratio);
    assert(current.height < lifted.height * .98);
  };
  await checkStretch(x + home.width * 1.1, "right", 1.07);
  await checkStretch(Math.max(2, x - home.width * .58), "left-edge", 1.14);
  await checkStretch(Math.min(width - 2, end + last.width * .58), "right-edge", 1.14);
  await checkStretch((x + end) / 2, "left", 1.07);
  await page.waitForFunction(mid => {
    const rect = document.querySelector("#tabs > .lg-drop").getBoundingClientRect();
    return Math.abs(rect.left + rect.width/2 - mid) < 8;
  }, (x+end)/2);
  if (width === 390 || width === 1280) {
    await page.waitForTimeout(320);
    fs.mkdirSync("screens", {recursive:true});
    await page.screenshot({path:"screens/" + engine + "-" + width + (reduced ? "-reduced" : "") + ".png"});
  }
  await page.mouse.move(end, y, {steps:10});
  await page.mouse.up();
  await page.locator("#settings").waitFor();
  await settled();
  const released = await rect();
  if (released) assert(released.width < lifted.width, "Release should relax the lens");
  assert.equal(await bar.evaluate(el => window.LiquidGlass.glass.get(el).drop.slide?.x ?? 0), 0);
  await page.locator("#mountains").check();
  await page.waitForFunction(() => document.querySelector("#wallpaper").src.endsWith("lake.webp") &&
    document.querySelector("#wallpaper").naturalWidth > 0);
  await page.locator("#mountains").uncheck();
  await page.waitForFunction(() => document.querySelector("#wallpaper").src.endsWith("dusk.svg") &&
    document.querySelector("#wallpaper").naturalWidth > 0);
  if (reduced) {
    assert(await page.locator("#lensMotion").isChecked());
    await page.locator("#lensMotion").uncheck();
    assert.equal(await page.locator("html").getAttribute("data-glass-motion"), "off");
    await page.locator("#lensMotion").check();
    await page.locator("#nav-home").tap();
  } else {
    await page.locator("#nav-home").click();
  }
  await page.locator("#lookup").waitFor();
  await settled();
  await page.locator("#nav-home").press("ArrowRight");
  await page.locator("#history").waitFor();
}

async function check(browser, width, height, reduced = false) {
  const page = await browser.newPage({viewport: {width, height}, hasTouch:width<700, reducedMotion:reduced?"reduce":"no-preference"});
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("https://t.me/**", route => route.fulfill({
    contentType:"text/html", body:'<p>Example post</p><script>parent.postMessage(JSON.stringify({event:"resize",height:900}),"*")</script>'
  }));
  await page.goto("http://127.0.0.1:8890/");
  await page.locator("#tabs.lg-tabs").waitFor();
  const overflow = await page.evaluate(() => {
    if (document.documentElement.scrollWidth <= innerWidth) return null;
    return [...document.body.querySelectorAll("*")].filter(el => el.getBoundingClientRect().right > innerWidth)
      .slice(0,10).map(el => [el.tagName, el.id, String(el.className), el.getBoundingClientRect().right]);
  });
  assert.equal(overflow, null, JSON.stringify({width, overflow}));
  assert(await page.evaluate(() => document.querySelector("#tabs").getBoundingClientRect().top >
    document.querySelector("#example").getBoundingClientRect().bottom));
  await page.locator("#link").fill("t.me/c/123/5");
  await page.locator("#submit").click();
  await page.locator("#error").waitFor();
  assert.match(await page.locator("#error").textContent(), /закрытая ссылка/);
  await page.locator("#clear").click();
  await page.locator("#link").fill("https://telegram.me/s/Telegram/0100?single");
  await page.locator('#result[data-processor="micropython"]').waitFor();
  assert.equal(await page.locator("#postTitle").textContent(), "@telegram · №100");
  assert.equal(await page.locator("#telegram").getAttribute("src"), "https://t.me/telegram/100?embed=1&dark=1&userpic=0");
  await page.locator("#result .dismiss").click();
  await page.locator("#telegram").waitFor({state:"detached"});
  await page.locator("#example").click();
  await page.frameLocator("#telegram").getByText("Example post").waitFor();
  await page.waitForFunction(() => document.querySelector("#preview").scrollTop > 0);
  await page.locator("#save").click();
  await page.locator("#result .dismiss").click();
  await page.locator("#nav-favorites").click();
  await page.locator("#favorites .entry").waitFor();
  await page.reload();
  await page.locator("#nav-history").click();
  await page.locator("#history .entry").waitFor();
  await page.locator("#erase").click();
  await page.locator("#eraseYes").click();
  await page.locator("#history .empty").waitFor();
  await page.locator("#nav-home").click();
  await checkLoupe(page, width, browser.browserType().name(), reduced);
  assert.deepEqual(errors, []);
  console.log("OK", width, height, reduced ? "reduced motion" : "full glass");
  await page.close();
}
(async () => {
  const webkit = process.argv.includes("--webkit");
  const browser = webkit ? await require("playwright-core").webkit.launch() : await chromium.launch({channel:"chrome", headless:true});
  try {
    const checks = webkit ? [[390,844],[390,844,true]] : [[320,568], [390,844], [1280,720], [1440,900],[390,844,true]];
    const results = await Promise.allSettled(checks.map(([w,h,reduced]) => check(browser,w,h,reduced)));
    const failed = results.filter(r => r.status === "rejected");
    if (failed.length) throw new AggregateError(failed.map(r => r.reason), "UI checks failed");
  } finally {
    await browser.close();
  }
})().catch(e => {console.error(e); process.exitCode=1;});
