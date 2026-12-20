// Run against a local static build. The CI test never contacts Telegram.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function check(browser, width, height) {
  const page = await browser.newPage({viewport: {width, height}, hasTouch:width<700});
  page.setDefaultTimeout(7000);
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
  const first = await page.locator("#nav-home").boundingBox();
  const last = await page.locator("#nav-settings").boundingBox();
  await page.mouse.move(first.x + first.width/2, first.y + first.height/2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width/2, last.y + last.height/2, {steps:12});
  await page.mouse.up();
  await page.locator("#settings").waitFor();
  assert.deepEqual(errors, []);
  console.log("OK", width, height);
  await page.close();
}
(async () => {
  const browser = await chromium.launch({channel:"chrome", headless:true});
  try {
    const checks = [[320,568], [390,844], [1280,720], [1440,900]];
    const results = await Promise.allSettled(checks.map(([w,h]) => check(browser,w,h)));
    const failed = results.filter(r => r.status === "rejected");
    if (failed.length) throw new AggregateError(failed.map(r => r.reason), "UI checks failed");
  } finally {
    await browser.close();
  }
})().catch(e => {console.error(e); process.exitCode=1;});
