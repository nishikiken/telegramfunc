// Run against a local static build. The CI test never contacts Telegram.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");

async function checkLens(page, width, engine, fallback) {
  const bar = page.locator("#tabs");
  const lens = page.locator("#lens");
  const home = await page.locator("#nav-home").boundingBox();
  const last = await page.locator("#nav-settings").boundingBox();
  const x = home.x + home.width/2, y = home.y + home.height/2;
  const end = last.x + last.width/2;
  const height = (await lens.boundingBox()).height;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(() => {
    const el = id => document.getElementById(id);
    return el("tabs").hasAttribute("data-lift") && +getComputedStyle(el("rail")).opacity < .5 &&
      getComputedStyle(el("lens")).backgroundColor === "rgba(0, 0, 0, 0)";
  });
  await page.waitForFunction(h => document.getElementById("lens").getBoundingClientRect().height > h * 1.10, height);
  // It must stay clear under a stationary finger past the tap timeout.
  await page.waitForTimeout(480);
  assert.notEqual(await bar.getAttribute("data-lift"), null);
  await page.mouse.move((x+end)/2, y, {steps:10});
  await page.waitForFunction(mid => {
    const rect = document.getElementById("lens").getBoundingClientRect();
    return Math.abs(rect.left + rect.width/2 - mid) < 6;
  }, (x+end)/2);
  if (width === 390 || width === 1280) {
    fs.mkdirSync("screens", {recursive:true});
    await page.screenshot({path:"screens/" + engine + "-" + width + (fallback ? "-fallback" : "") + ".png"});
  }
  await page.mouse.move(end, y, {steps:10});
  await page.mouse.up();
  await page.locator("#settings").waitFor();
  await page.waitForFunction(() => !document.getElementById("tabs").hasAttribute("data-lift"));
  await page.waitForFunction(h => Math.abs(document.getElementById("lens").getBoundingClientRect().height - h) < 1, height);
  if (fallback) {
    assert(await page.locator("#lensMotion").isChecked());
    await page.locator("#lensMotion").uncheck();
    assert(!await page.locator("#tabs").evaluate(e => e.classList.contains("motion")));
    await page.locator("#lensMotion").check();
    await page.locator("#nav-home").tap();
  } else {
    await page.locator("#nav-home").click();
  }
  await page.locator("#lookup").waitFor();
  await page.waitForFunction(() => !document.getElementById("tabs").hasAttribute("data-lift"));
  await page.waitForFunction(left => Math.abs(document.getElementById("lens").getBoundingClientRect().x - left) < 1, home.x);
  await page.locator("#nav-home").press("ArrowRight");
  await page.locator("#history").waitFor();
}

async function check(browser, width, height, fallback = false) {
  const page = await browser.newPage({viewport: {width, height}, hasTouch:width<700, reducedMotion:fallback?"reduce":"no-preference"});
  page.setDefaultTimeout(12000);
  if (fallback) await page.route("**/liquid-glass.min.js", route => route.abort());
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("https://t.me/**", route => route.fulfill({
    contentType:"text/html", body:'<p>Example post</p><script>parent.postMessage(JSON.stringify({event:"resize",height:900}),"*")</script>'
  }));
  await page.goto("http://127.0.0.1:8890/");
  if (!fallback) await page.locator("#rail.lg-host").waitFor();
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
  assert(await page.locator("#error").isVisible());
  await page.locator("#clear").click();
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
  await checkLens(page, width, browser.browserType().name(), fallback);
  assert.deepEqual(errors, []);
  console.log("OK", width, height, fallback ? "no library + reduced motion" : "full glass");
  await page.close();
}
(async () => {
  const webkit = process.argv.includes("--webkit");
  const browser = webkit ? await require("playwright-core").webkit.launch() : await chromium.launch({channel:"chrome", headless:true});
  try {
    const checks = webkit ? [[390,844],[390,844,true]] : [[320,568], [390,844], [1280,720], [1440,900],[390,844,true]];
    const results = await Promise.allSettled(checks.map(([w,h,fallback]) => check(browser,w,h,fallback)));
    const failed = results.filter(r => r.status === "rejected");
    if (failed.length) throw new AggregateError(failed.map(r => r.reason), "UI checks failed");
  } finally {
    await browser.close();
  }
})().catch(e => {console.error(e); process.exitCode=1;});
