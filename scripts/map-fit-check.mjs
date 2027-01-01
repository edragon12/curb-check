import { chromium } from "playwright";

const origin = process.env.BASE_URL ?? "http://127.0.0.1:3012";
const viewports = [
  { name: "1280", width: 1280, height: 900 },
  { name: "360", width: 360, height: 780 },
  { name: "390", width: 390, height: 844 },
  { name: "430", width: 430, height: 860 },
];

function assertInside(label, box, area) {
  const inset = 1;
  if (
    box.left < area.left - inset ||
    box.top < area.top - inset ||
    box.right > area.right + inset ||
    box.bottom > area.bottom + inset
  ) {
    throw new Error(
      `${label} is outside the unobscured map area: marker ${JSON.stringify(box)} area ${JSON.stringify(area)}`,
    );
  }
}

async function checkViewport(browser, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    timezoneId: "America/Chicago",
    isMobile: viewport.width < 500,
    hasTouch: viewport.width < 500,
  });
  const page = await context.newPage();
  await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".map-root", { timeout: 30000 });
  const dismiss = page.locator("button", { hasText: "Dismiss" });
  if (await dismiss.count()) await dismiss.click();

  const input = page.locator('input[aria-label="Where are you headed? Restaurant, address, camera..."]');
  await input.click();
  await input.fill("Perry's Steakhouse");
  const suggestion = page.locator(".search-results button").filter({ hasText: "Perry" }).first();
  await suggestion.waitFor({ timeout: 20000 });
  await suggestion.click();
  await page.locator(".recs-sheet").waitFor({ timeout: 30000 });
  await page.locator(".map-root .pin.rank-1").waitFor({ state: "attached", timeout: 30000 });
  await page.locator(".map-root .pin.rank-2").waitFor({ state: "attached", timeout: 30000 });
  await page.locator(".map-root .pin.rank-3").waitFor({ state: "attached", timeout: 30000 });
  await page.locator(".map-root .pin.dest").waitFor({ state: "attached", timeout: 30000 });
  await page.waitForTimeout(1200);

  const measured = await page.evaluate(() => {
    const map = document.querySelector(".map-root")?.getBoundingClientRect();
    const panel = document.querySelector(".recs-sheet")?.getBoundingClientRect();
    if (!map || !panel) throw new Error("Map or results panel is missing");
    const mobile = window.innerWidth < 900;
    const legend = document.querySelector(".map-legend");
    const legendBox = legend && getComputedStyle(legend).display !== "none" ? legend.getBoundingClientRect() : null;
    const area = {
      left: map.left,
      top: map.top,
      right: mobile ? map.right : Math.min(map.right, panel.left),
      bottom: mobile ? Math.min(map.bottom, panel.top) : legendBox ? Math.min(map.bottom, legendBox.top) : map.bottom,
    };
    const markerBox = (selector) => {
      const pin = document.querySelector(`.map-root ${selector}`);
      const el = pin?.closest(".maplibregl-marker") ?? pin;
      if (!el) throw new Error(`Missing marker ${selector}`);
      const box = el.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    };
    return {
      area,
      markers: {
        destination: markerBox(".pin.dest"),
        rank1: markerBox(".pin.rank-1"),
        rank2: markerBox(".pin.rank-2"),
        rank3: markerBox(".pin.rank-3"),
      },
    };
  });

  for (const [label, box] of Object.entries(measured.markers)) {
    assertInside(`${viewport.name} ${label}`, box, measured.area);
  }

  await page.locator('button[aria-label^="Filters"]').click();
  await page.locator('.filters-sheet .stay-chip', { hasText: /^4h$/ }).click();
  await page.locator('button[aria-label="Close filters"]').click();
  await page.locator(".map-root .pin.rank-1").waitFor({ state: "attached", timeout: 30000 });
  await page.waitForTimeout(1200);
  const afterDuration = await page.evaluate(() => {
    const map = document.querySelector(".map-root")?.getBoundingClientRect();
    const panel = document.querySelector(".recs-sheet")?.getBoundingClientRect();
    if (!map || !panel) throw new Error("Map or results panel is missing after duration change");
    const mobile = window.innerWidth < 900;
    const legend = document.querySelector(".map-legend");
    const legendBox = legend && getComputedStyle(legend).display !== "none" ? legend.getBoundingClientRect() : null;
    const area = {
      left: map.left,
      top: map.top,
      right: mobile ? map.right : Math.min(map.right, panel.left),
      bottom: mobile ? Math.min(map.bottom, panel.top) : legendBox ? Math.min(map.bottom, legendBox.top) : map.bottom,
    };
    const markerBox = (selector) => {
      const pin = document.querySelector(`.map-root ${selector}`);
      const el = pin?.closest(".maplibregl-marker") ?? pin;
      if (!el) throw new Error(`Missing marker ${selector}`);
      const box = el.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    };
    return {
      area,
      markers: {
        destination: markerBox(".pin.dest"),
        rank1: markerBox(".pin.rank-1"),
        rank2: markerBox(".pin.rank-2"),
        rank3: markerBox(".pin.rank-3"),
      },
    };
  });
  for (const [label, box] of Object.entries(afterDuration.markers)) {
    assertInside(`${viewport.name} 4h ${label}`, box, afterDuration.area);
  }

  const resized = viewport.width >= 900 ? { width: 1100, height: 800 } : { width: viewport.width, height: 720 };
  await page.setViewportSize(resized);
  await page.waitForTimeout(1400);
  const afterResize = await page.evaluate(() => {
    const map = document.querySelector(".map-root")?.getBoundingClientRect();
    const panel = document.querySelector(".recs-sheet")?.getBoundingClientRect();
    if (!map || !panel) throw new Error("Map or results panel is missing after resize");
    const mobile = window.innerWidth < 900;
    const legend = document.querySelector(".map-legend");
    const legendBox = legend && getComputedStyle(legend).display !== "none" ? legend.getBoundingClientRect() : null;
    const area = {
      left: map.left,
      top: map.top,
      right: mobile ? map.right : Math.min(map.right, panel.left),
      bottom: mobile ? Math.min(map.bottom, panel.top) : legendBox ? Math.min(map.bottom, legendBox.top) : map.bottom,
    };
    const markerBox = (selector) => {
      const pin = document.querySelector(`.map-root ${selector}`);
      const el = pin?.closest(".maplibregl-marker") ?? pin;
      if (!el) throw new Error(`Missing marker ${selector}`);
      const box = el.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    };
    return {
      area,
      markers: {
        destination: markerBox(".pin.dest"),
        rank1: markerBox(".pin.rank-1"),
        rank2: markerBox(".pin.rank-2"),
        rank3: markerBox(".pin.rank-3"),
      },
    };
  });
  for (const [label, box] of Object.entries(afterResize.markers)) {
    assertInside(`${viewport.name} resized ${label}`, box, afterResize.area);
  }
  await context.close();
  console.log(`ok  ${viewport.name} destination and ranked markers are inside the unobscured map`);
}

const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of viewports) {
    await checkViewport(browser, viewport);
  }
} finally {
  await browser.close();
}
