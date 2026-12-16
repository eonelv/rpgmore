const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    p.on("pageerror", (e) => console.error(e));
    await p.goto(pathToFileURL(path.join(__dirname, "index.html")) + "?proof");
    const labels = await p.evaluate(() => names);
    for (const [i, name] of labels.entries()) {
      const tall = i === 3 || i === 8;
      await p.setViewportSize({
        width: tall ? 750 : 1334,
        height: tall ? 1334 : 750,
      });
      const errors = await p.evaluate(async (i) => {
        draw(i);
        await Promise.all([...document.images].map((img) => img.decode()));
        await document.fonts.ready;
        return [...main.querySelectorAll("*")]
          .filter((el) => {
            if (el instanceof SVGElement) return false;
            const r = el.getBoundingClientRect();
            return (
              r.right > innerWidth + 1 ||
              r.bottom > innerHeight + 1 ||
              r.left < 0 ||
              r.top < 0 ||
              (el.scrollWidth > el.clientWidth + 8 && el.clientWidth > 0) ||
              (el.scrollHeight > el.clientHeight + 8 && el.clientHeight > 0)
            );
          })
          .map((el) => el.className + " " + el.textContent.slice(0, 14));
      }, i);
      if (errors.length) console.log(name, errors);
      await p.screenshot({
        path: path.join(
          __dirname,
          "screens",
          String(i + 1).padStart(2, "0") + "-" + name + ".png",
        ),
      });
    }
  } finally {
    await browser.close();
  }
})();
