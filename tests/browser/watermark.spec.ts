import { expect, test, type Locator } from "@playwright/test";
import type { ChunkifyPlayer } from "../../packages/player/src/index.js";

const logo = "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="white"/></svg>`);

test.beforeEach(async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.evaluate(() => customElements.whenDefined("chunkify-player"));
});

async function render(page: import("@playwright/test").Page, attributes: string) {
  await page.evaluate((attributes) => {
    document.body.style.margin = "0";
    document.body.innerHTML = `<chunkify-player style="width: 640px; aspect-ratio: 16 / 9"
      src="/tests/fixtures/media/video.mp4" muted playsinline ${attributes}></chunkify-player>`;
  }, attributes);
  return page.locator("chunkify-player");
}

function watermarkState(player: Locator) {
  return player.evaluate((element: ChunkifyPlayer) => {
    const layer = element.shadowRoot!.querySelector<HTMLElement>(".watermark-layer")!;
    const image = element.shadowRoot!.querySelector<HTMLImageElement>("[part=watermark]")!;
    const host = element.getBoundingClientRect();
    const rect = image.getBoundingClientRect();
    // Effective opacity through the flat tree, including slots and the theme's shadow root.
    let opacity = 1;
    for (let node: Element | null = image; node && node !== element;) {
      opacity *= Number(getComputedStyle(node).opacity);
      const root = node.getRootNode();
      node = node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
    }
    return {
      shown: !layer.hidden && rect.width > 0 && opacity === 1,
      src: image.getAttribute("src"),
      position: image.dataset.position,
      controlsVisible: layer.hasAttribute("data-controls-visible"),
      top: Math.round(rect.top - host.top),
      right: Math.round(host.right - rect.right),
      bottom: Math.round(host.bottom - rect.bottom),
      left: Math.round(rect.left - host.left),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  });
}

// Waits for the clearance transition so positions are measured at rest.
async function settle(player: Locator) {
  await player.evaluate(async (element: ChunkifyPlayer) => {
    const image = element.shadowRoot!.querySelector("[part=watermark]")!;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(image.getAnimations().map((animation) => animation.finished));
  });
}

test("shows only https and data:image watermark sources", async ({ page }) => {
  const player = await render(page, "");
  expect(await watermarkState(player)).toMatchObject({ shown: false, src: null });

  for (const source of ["http://example.com/logo.png", "javascript:alert(1)", "data:text/html,<p>",
    "ftp://example.com/logo.png", "   "]) {
    await player.evaluate((element: ChunkifyPlayer, source) => { element.watermarkSrc = source; }, source);
    expect(await watermarkState(player)).toMatchObject({ shown: false, src: null });
  }

  await player.evaluate((element: ChunkifyPlayer, source) => { element.watermarkSrc = source; }, logo);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, src: logo });

  // An https URL is passed to the image as given, without crossorigin, so the logo host needs no CORS.
  await page.route("https://cdn.example.com/**", (route) => route.fulfill({
    contentType: "image/svg+xml",
    body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40"/></svg>`,
  }));
  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkSrc = "https://cdn.example.com/logo.svg"; });
  await expect.poll(() => watermarkState(player)).toMatchObject({
    shown: true, src: "https://cdn.example.com/logo.svg",
  });
  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const image = element.shadowRoot!.querySelector<HTMLImageElement>("[part=watermark]")!;
    return {
      crossOrigin: image.hasAttribute("crossorigin"),
      alt: image.alt,
      pointerEvents: getComputedStyle(image).pointerEvents,
    };
  })).toEqual({ crossOrigin: false, alt: "", pointerEvents: "none" });

  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkSrc = null; });
  expect(await watermarkState(player)).toMatchObject({ shown: false, src: null });
  await expect(player).not.toHaveAttribute("watermark-src");
});

test("hides the watermark when the image cannot load", async ({ page }) => {
  await page.route("https://cdn.example.com/**", (route) => route.fulfill({ status: 404 }));
  const player = await render(page, `watermark-src="https://cdn.example.com/missing.png"`);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    element.shadowRoot!.querySelector<HTMLImageElement>("[part=watermark]")!.complete)).toBe(true);
  expect(await watermarkState(player)).toMatchObject({ shown: false });

  await player.evaluate((element: ChunkifyPlayer, source) => { element.watermarkSrc = source; }, logo);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true });
});

test("places the watermark in a whitelisted corner with a clamped offset", async ({ page }) => {
  // 640 x 360: the offset is a percentage of the 360px side and the logo is 10% of it tall.
  const player = await render(page, `watermark-src="${logo}"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true });
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    position: element.watermarkPosition, offset: element.watermarkOffset,
  }))).toEqual({ position: "top-right", offset: 3 });
  expect(await watermarkState(player)).toMatchObject({ position: "top-right", top: 11, right: 11, width: 36, height: 36 });

  for (const position of ["top-left", "bottom-left", "bottom-right"] as const) {
    await player.evaluate((element: ChunkifyPlayer, position) => {
      element.watermarkPosition = position;
      element.watermarkOffset = 5;
    }, position);
    await settle(player);
    const state = await watermarkState(player);
    expect(state.position).toBe(position);
    const [vertical, horizontal] = position.split("-") as ["top" | "bottom", "left" | "right"];
    expect(state[vertical]).toBe(18);
    expect(state[horizontal]).toBe(18);
  }

  for (const [value, offset] of [["-4", 0], ["35", 20], ["2.5", 2.5], ["abc", 3], ["", 3], ["1e400", 3]] as const) {
    await player.evaluate((element: ChunkifyPlayer, value) => {
      element.setAttribute("watermark-offset", value);
    }, value);
    expect(await player.evaluate((element: ChunkifyPlayer) => ({
      offset: element.watermarkOffset,
      style: element.shadowRoot!.querySelector<HTMLElement>(".watermark-layer")!.style
        .getPropertyValue("--chunkify-watermark-offset"),
    }))).toEqual({ offset, style: `${offset}cqmin` });
  }

  for (const value of ["center", "TOP-LEFT", "top-left; color: red", ""]) {
    await player.evaluate((element: ChunkifyPlayer, value) => {
      element.setAttribute("watermark-position", value);
    }, value);
    expect(await player.evaluate((element: ChunkifyPlayer) => element.watermarkPosition)).toBe("top-right");
    expect(await watermarkState(player)).toMatchObject({ position: "top-right" });
  }
});

test("sets the watermark opacity on the logo only, clamped from 0 to 1", async ({ page }) => {
  const player = await render(page, `controls watermark-src="${logo}" brand-src="${logo}"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true });
  const state = () => player.evaluate((element: ChunkifyPlayer) => {
    const root = element.shadowRoot!;
    return {
      opacity: element.watermarkOpacity,
      style: root.querySelector<HTMLElement>(".watermark-layer")!.style.getPropertyValue("--chunkify-watermark-opacity"),
      image: Number(getComputedStyle(root.querySelector("[part=watermark]")!).opacity),
      layer: Number(getComputedStyle(root.querySelector(".watermark-layer")!).opacity),
      brand: Number(getComputedStyle(root.querySelector(".brand")!).opacity),
      brandLogo: Number(getComputedStyle(root.querySelector("[part=brand-logo]")!).opacity),
    };
  });
  // The control-bar logo keeps its own opacity whatever the watermark opacity is.
  const { brand, brandLogo } = await state();
  expect(await state()).toEqual({ opacity: 1, style: "1", image: 1, layer: 1, brand, brandLogo });

  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkOpacity = 0.5; });
  await expect(player).toHaveAttribute("watermark-opacity", "0.5");
  expect(await state()).toEqual({ opacity: 0.5, style: "0.5", image: 0.5, layer: 1, brand, brandLogo });

  for (const [value, opacity] of [["1.5", 1], ["-0.2", 0], [" 0.25 ", 0.25], ["0", 0], ["abc", 1], ["", 1],
    ["1e400", 1]] as const) {
    await player.evaluate((element: ChunkifyPlayer, value) => {
      element.setAttribute("watermark-opacity", value);
    }, value);
    expect(await state()).toMatchObject({ opacity, style: String(opacity), image: opacity });
  }

  // Opacity does not move the logo or change its size.
  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkOpacity = 0.4; });
  await settle(player);
  expect(await watermarkState(player)).toMatchObject({ top: 11, right: 11, width: 36, height: 36 });

  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkOpacity = null; });
  await expect(player).not.toHaveAttribute("watermark-opacity");
  expect(await state()).toMatchObject({ opacity: 1, image: 1 });
});

test("sizes the watermark against the player's smaller side", async ({ page }) => {
  const player = await render(page, `watermark-src="${logo}"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true });
  // Portrait 300 x 480: the smaller side is the width.
  await player.evaluate((element: ChunkifyPlayer) => { element.style.cssText = "width: 300px; height: 480px"; });
  expect(await watermarkState(player)).toMatchObject({ height: 30, width: 30, top: 9, right: 9 });
  // The height is clamped between 24px and 160px.
  await player.evaluate((element: ChunkifyPlayer) => { element.style.cssText = "width: 200px; height: 120px"; });
  expect(await watermarkState(player)).toMatchObject({ height: 24 });
  await player.evaluate((element: ChunkifyPlayer) => { element.style.cssText = "width: 3200px; height: 1800px"; });
  expect(await watermarkState(player)).toMatchObject({ height: 160 });
});

test("scales the watermark with watermark-size", async ({ page }) => {
  // 640 x 360: the smaller side is 360px.
  const player = await render(page, `watermark-src="${logo}" watermark-size="50"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, height: 18, width: 18 });
  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkSize = 200; });
  expect(await watermarkState(player)).toMatchObject({ height: 72, width: 72 });
  // The offset is unchanged by the size.
  expect(await watermarkState(player)).toMatchObject({ top: 11, right: 11 });
  // The 24px and 160px bounds scale with the size.
  await player.evaluate((element: ChunkifyPlayer) => { element.style.cssText = "width: 200px; height: 120px"; });
  expect(await watermarkState(player)).toMatchObject({ height: 48 });
  await player.evaluate((element: ChunkifyPlayer) => {
    element.style.cssText = "width: 3200px; height: 1800px";
    element.watermarkSize = 50;
  });
  expect(await watermarkState(player)).toMatchObject({ height: 80 });
  // Out-of-range and invalid values are clamped or use the default.
  await player.evaluate((element: ChunkifyPlayer) => {
    element.style.cssText = "width: 640px; aspect-ratio: 16 / 9";
    element.setAttribute("watermark-size", "1000");
  });
  expect(await player.evaluate((element: ChunkifyPlayer) => element.watermarkSize)).toBe(300);
  expect(await watermarkState(player)).toMatchObject({ height: 108 });
  await player.evaluate((element: ChunkifyPlayer) => { element.setAttribute("watermark-size", "0"); });
  expect(await player.evaluate((element: ChunkifyPlayer) => element.watermarkSize)).toBe(1);
  await player.evaluate((element: ChunkifyPlayer) => { element.setAttribute("watermark-size", "large"); });
  expect(await watermarkState(player)).toMatchObject({ height: 36 });
  await player.evaluate((element: ChunkifyPlayer) => { element.watermarkSize = null; });
  await expect(player).not.toHaveAttribute("watermark-size");
  expect(await watermarkState(player)).toMatchObject({ height: 36 });
});

test("shows wide logos at the same height and caps their width", async ({ page }) => {
  const wordmark = (ratio: number) => "data:image/svg+xml," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ratio * 10} 10"><rect width="100%" height="100%"/></svg>`);
  const player = await render(page, `watermark-src="${wordmark(3)}"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, height: 36, width: 108 });
  // A 10:1 logo fits within 30% of the smaller side, aligned to its corner.
  await player.evaluate((element: ChunkifyPlayer, source) => { element.watermarkSrc = source; }, wordmark(10));
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, width: 108, right: 11 });
});

test("keeps bottom watermarks above the controls while they are shown", async ({ page }) => {
  const player = await render(page, `controls watermark-src="${logo}" watermark-position="bottom-right"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, controlsVisible: true });
  await settle(player);
  const controlsTop = await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    const host = element.getBoundingClientRect();
    const range = theme.mediaController.querySelector("media-time-range")!.getBoundingClientRect();
    return Math.round(host.bottom - range.top);
  });
  // Paused with controls: the offset is measured from the top of the controls.
  expect(await watermarkState(player)).toMatchObject({ bottom: controlsTop + 11 });

  // Playing with the controls hidden: back in the corner.
  await player.evaluate(async (element: ChunkifyPlayer) => {
    element.media.loop = true;
    await element.media.play();
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.setAttribute("userinactive", "");
  });
  await expect.poll(() => watermarkState(player)).toMatchObject({ controlsVisible: false });
  await settle(player);
  // The controls fade out over a second; the logo must stay fully visible.
  await page.waitForTimeout(1200);
  expect(await watermarkState(player)).toMatchObject({ shown: true, bottom: 11 });

  // Showing the controls again moves the logo back up.
  await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.removeAttribute("userinactive");
  });
  await expect.poll(() => watermarkState(player)).toMatchObject({ controlsVisible: true });

  // Without controls there is nothing to avoid.
  await player.evaluate((element: ChunkifyPlayer) => { element.controls = false; });
  await settle(player);
  expect(await watermarkState(player)).toMatchObject({ controlsVisible: false, bottom: 11 });

  // Top corners are unaffected by bottom controls.
  await player.evaluate((element: ChunkifyPlayer) => {
    element.controls = true;
    element.watermarkPosition = "top-left";
  });
  await settle(player);
  expect(await watermarkState(player)).toMatchObject({ controlsVisible: true, top: 11, left: 11 });
});

test("hides the watermark with the controls when autohide is set", async ({ page }) => {
  const player = await render(page,
    `controls watermark-src="${logo}" watermark-position="bottom-right" watermark-autohide`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, controlsVisible: true });
  await settle(player);
  const { bottom } = await watermarkState(player);
  expect(bottom).toBeGreaterThan(11);
  const opacity = () => player.evaluate((element: ChunkifyPlayer) =>
    Number(getComputedStyle(element.shadowRoot!.querySelector(".watermark-layer")!).opacity));

  await player.evaluate(async (element: ChunkifyPlayer) => {
    element.media.loop = true;
    await element.media.play();
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.setAttribute("userinactive", "");
  });
  // It fades out where it is instead of moving back to the corner.
  await expect.poll(opacity).toBe(0);
  expect(await watermarkState(player)).toMatchObject({ bottom });

  await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.removeAttribute("userinactive");
  });
  await expect.poll(opacity).toBe(1);

  // Turning autohide off keeps the logo shown while the controls hide.
  await player.evaluate((element: ChunkifyPlayer) => {
    element.watermarkAutohide = false;
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.setAttribute("userinactive", "");
  });
  await expect.poll(() => watermarkState(player)).toMatchObject({ controlsVisible: false });
  await page.waitForTimeout(1200);
  expect(await opacity()).toBe(1);
});

test("still hides a semi-transparent watermark with the controls when autohide is set", async ({ page }) => {
  const player = await render(page, `controls watermark-src="${logo}" watermark-position="bottom-right"
    watermark-opacity="0.6" watermark-autohide`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ controlsVisible: true });
  await settle(player);
  const { bottom } = await watermarkState(player);
  expect(bottom).toBeGreaterThan(11);
  const opacity = () => player.evaluate((element: ChunkifyPlayer) => ({
    layer: Number(getComputedStyle(element.shadowRoot!.querySelector(".watermark-layer")!).opacity),
    image: Number(getComputedStyle(element.shadowRoot!.querySelector("[part=watermark]")!).opacity),
  }));
  expect(await opacity()).toEqual({ layer: 1, image: 0.6 });

  await player.evaluate(async (element: ChunkifyPlayer) => {
    element.media.loop = true;
    await element.media.play();
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.setAttribute("userinactive", "");
  });
  await expect.poll(opacity).toEqual({ layer: 0, image: 0.6 });
  expect(await watermarkState(player)).toMatchObject({ bottom });

  await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.removeAttribute("userinactive");
  });
  await expect.poll(opacity).toEqual({ layer: 1, image: 0.6 });
});

test("keeps the watermark when the theme changes and in fullscreen", async ({ page, browserName }) => {
  const player = await render(page, `controls watermark-src="${logo}"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true });

  await player.evaluate((element: ChunkifyPlayer) => { element.theme = "classic"; });
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, top: 11, right: 11 });
  await player.evaluate((element: ChunkifyPlayer) => { element.theme = "default"; });
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true, top: 11, right: 11 });

  test.skip(browserName === "webkit", "Playwright WebKit does not enter element fullscreen.");
  await player.locator("media-fullscreen-button").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.localName ?? null)).toBe("chunkify-player");
  // The logo stays inside the fullscreen controller and scales with it.
  const smallerSide = () => player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    const rect = theme.mediaController.getBoundingClientRect();
    return Math.min(rect.width, rect.height);
  });
  await expect.poll(smallerSide).toBeGreaterThan(360);
  const fullscreenSize = await smallerSide();
  await expect.poll(() => watermarkState(player)).toMatchObject({
    shown: true,
    height: Math.round(Math.min(Math.max(fullscreenSize * 0.1, 24), 160)),
  });
  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    const layer = element.shadowRoot!.querySelector(".watermark-layer")!;
    return theme.mediaController.matches(":fullscreen")
      && layer.assignedSlot !== null && theme.mediaController.contains(layer.assignedSlot);
  })).toBe(true);
});

test("never blocks clicks on the player", async ({ page }) => {
  const player = await render(page, `controls watermark-src="${logo}" watermark-position="bottom-left"`);
  await expect.poll(() => watermarkState(player)).toMatchObject({ shown: true });
  await settle(player);
  const point = await player.evaluate((element: ChunkifyPlayer) => {
    const rect = element.shadowRoot!.querySelector("[part=watermark]")!.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(false);
});
