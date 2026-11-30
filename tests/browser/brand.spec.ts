import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ChunkifyPlayer } from "../../packages/player/src/index.js";

const logo = "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 20"><rect width="80" height="20" fill="white"/></svg>`);

test.beforeEach(async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.evaluate(() => customElements.whenDefined("chunkify-player"));
});

async function render(page: Page, attributes: string, width = 640) {
  await page.evaluate(({ attributes, width }) => {
    document.body.style.margin = "0";
    document.body.innerHTML = `<chunkify-player style="width: ${width}px; aspect-ratio: 16 / 9"
      src="/tests/fixtures/media/video.mp4" muted playsinline controls ${attributes}></chunkify-player>`;
  }, { attributes, width });
  return page.locator("chunkify-player");
}

function brandState(player: Locator) {
  return player.evaluate((element: ChunkifyPlayer) => {
    const brand = element.shadowRoot!.querySelector<HTMLAnchorElement>("[part=brand]")!;
    const image = brand.querySelector("img")!;
    const rect = brand.getBoundingClientRect();
    return {
      shown: !brand.hidden && rect.width > 0 && rect.height > 0,
      src: image.getAttribute("src"),
      href: brand.getAttribute("href"),
      target: brand.getAttribute("target"),
      rel: brand.getAttribute("rel"),
      label: brand.getAttribute("aria-label"),
      hidden: brand.getAttribute("aria-hidden"),
      height: Math.round(image.getBoundingClientRect().height),
    };
  });
}

test("shows only https and data:image control-bar logos", async ({ page }) => {
  const player = await render(page, "");
  expect(await brandState(player)).toMatchObject({ shown: false, src: null });

  for (const source of ["http://example.com/logo.png", "javascript:alert(1)", "data:text/html,<p>", " "]) {
    await player.evaluate((element: ChunkifyPlayer, source) => { element.brandSrc = source; }, source);
    expect(await brandState(player)).toMatchObject({ shown: false, src: null });
  }

  await player.evaluate((element: ChunkifyPlayer, source) => { element.brandSrc = source; }, logo);
  await expect.poll(() => brandState(player)).toMatchObject({ shown: true, src: logo, height: 20 });
  expect(await player.evaluate((element: ChunkifyPlayer) =>
    element.shadowRoot!.querySelector("[part=brand-logo]")!.hasAttribute("crossorigin"))).toBe(false);

  await player.evaluate((element: ChunkifyPlayer) => { element.brandSrc = null; });
  expect(await brandState(player)).toMatchObject({ shown: false, src: null });
});

test("hides the control-bar logo when the image cannot load", async ({ page }) => {
  await page.route("https://cdn.example.com/**", (route) => route.fulfill({ status: 404 }));
  const player = await render(page, `brand-src="https://cdn.example.com/missing.svg"`);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    element.shadowRoot!.querySelector<HTMLImageElement>("[part=brand-logo]")!.complete)).toBe(true);
  expect(await brandState(player)).toMatchObject({ shown: false });
});

test("links the control-bar logo to http and https pages in a new tab", async ({ page }) => {
  const player = await render(page, `brand-src="${logo}" brand-href="https://www.example.com/about"
    brand-label="Example Co"`);
  await expect.poll(() => brandState(player)).toMatchObject({
    shown: true,
    href: "https://www.example.com/about",
    target: "_blank",
    rel: "noopener noreferrer",
    label: "Example Co (opens in a new tab)",
    hidden: null,
  });

  // Without a label, the link is named after its host.
  await player.evaluate((element: ChunkifyPlayer) => {
    element.brandLabel = null;
    element.brandHref = "http://example.org/";
  });
  expect(await brandState(player)).toMatchObject({
    href: "http://example.org/", label: "example.org (opens in a new tab)",
  });

  for (const href of ["javascript:alert(1)", "data:text/html,<p>", "mailto:hello@example.com", ""]) {
    await player.evaluate((element: ChunkifyPlayer, href) => { element.brandHref = href; }, href);
    expect(await brandState(player)).toMatchObject({ shown: true, href: null, target: null, rel: null });
  }

  // Without a link or label, the logo is decorative.
  expect(await brandState(player)).toMatchObject({ label: null, hidden: "" });
  await player.evaluate((element: ChunkifyPlayer) => { element.brandLabel = "Example Co"; });
  expect(await brandState(player)).toMatchObject({ label: "Example Co", hidden: null });
});

test("places the control-bar logo after the fullscreen button in both themes", async ({ page }) => {
  const player = await render(page, `brand-src="${logo}"`, 800);
  for (const theme of ["default", "classic"]) {
    await player.evaluate((element: ChunkifyPlayer, theme) => { element.theme = theme; }, theme);
    await expect.poll(() => brandState(player)).toMatchObject({ shown: true });
    expect(await player.evaluate((element: ChunkifyPlayer) => {
      const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
      const bar = theme.mediaController.querySelector("media-control-bar")!;
      const fullscreen = bar.querySelector("media-fullscreen-button")!.getBoundingClientRect();
      const brand = element.shadowRoot!.querySelector("[part=brand]")!.getBoundingClientRect();
      return {
        lastInBar: bar.lastElementChild?.localName === "slot",
        afterFullscreen: brand.left >= fullscreen.right,
        sameRow: Math.abs((brand.top + brand.bottom) / 2 - (fullscreen.top + fullscreen.bottom) / 2) <= 1,
        insideBar: brand.right <= bar.getBoundingClientRect().right,
      };
    }), theme).toEqual({ lastInBar: true, afterFullscreen: true, sameRow: true, insideBar: true });
  }
});

test("drops the control-bar logo on narrow players", async ({ page }) => {
  const player = await render(page, `brand-src="${logo}"`, 340);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    !element.shadowRoot!.querySelector<HTMLElement>("[part=brand]")!.hidden)).toBe(true);
  expect(await brandState(player)).toMatchObject({ shown: false });
  await player.evaluate((element: ChunkifyPlayer) => { element.style.width = "400px"; });
  await expect.poll(() => brandState(player)).toMatchObject({ shown: true });
});

test("adds the control-bar logo to custom themes with a control bar", async ({ page }) => {
  await page.evaluate(async () => {
    const { registerPlayerTheme } = await import("@chunkify/player");
    const template = document.createElement("template");
    template.innerHTML = `<media-controller>
      <slot name="media" slot="media"></slot>
      <media-control-bar><media-play-button></media-play-button></media-control-bar>
    </media-controller>`;
    registerPlayerTheme("brand-fixture", template);
  });
  // The theme defines no xs breakpoint, so the logo stays even on narrow players.
  const player = await render(page, `theme="brand-fixture" brand-src="${logo}"`, 300);
  await expect.poll(() => brandState(player)).toMatchObject({ shown: true });
});

test("hides the control-bar logo with the controls", async ({ page }) => {
  const player = await render(page, `brand-src="${logo}"`);
  await expect.poll(() => brandState(player)).toMatchObject({ shown: true });
  const barOpacity = () => player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    return Number(getComputedStyle(theme.mediaController.querySelector("media-control-bar")!).opacity);
  });
  await player.evaluate(async (element: ChunkifyPlayer) => {
    element.media.loop = true;
    await element.media.play();
    const theme = element.shadowRoot!.querySelector<HTMLElement & { mediaController: HTMLElement }>("[part=theme]")!;
    theme.mediaController.setAttribute("userinactive", "");
  });
  await expect.poll(barOpacity).toBe(0);

  // Without controls there is no control bar to show it in.
  await player.evaluate((element: ChunkifyPlayer) => { element.controls = false; });
  expect(await brandState(player)).toMatchObject({ shown: false });
});
