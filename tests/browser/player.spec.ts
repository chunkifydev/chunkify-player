import { expect, test, type Locator } from "@playwright/test";
import type { ChunkifyPlayer } from "../../packages/player/src/index.js";

async function waitForMenuAnimation(menu: Locator) {
  await menu.evaluate(async (element) => {
    while (true) {
      // Resizing can cancel and replace a transition as breakpoints update.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const animations = [...element.getAnimations({ subtree: true }),
        ...element.shadowRoot!.getAnimations()].filter((animation) => animation.playState !== "finished");
      if (!animations.length) return;
      await Promise.allSettled(animations.map((animation) => animation.finished));
    }
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.evaluate(() => customElements.whenDefined("chunkify-player"));
});

test("selects a registered theme by name without replacing the media element", async ({ page }) => {
  await page.evaluate(async () => {
    const { registerPlayerTheme } = await import("@chunkify/player");
    const template = document.createElement("template");
    template.innerHTML = `<media-controller data-theme="fixture">
      <slot name="media" slot="media"></slot>
    </media-controller>`;
    registerPlayerTheme("fixture", template);
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/video.mp4" controls></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    property: element.theme,
    hasControls: Boolean(element.shadowRoot?.querySelector("[part=theme]")
      ?.shadowRoot?.querySelector("media-control-bar")),
  }))).toEqual({ property: "default", hasControls: true });

  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const media = element.media;
    element.theme = "fixture";
    return {
      preservedMedia: element.media === media,
      property: element.theme,
      rendered: element.shadowRoot?.querySelector("[part=theme]")
        ?.shadowRoot?.querySelector("media-controller")?.getAttribute("data-theme"),
    };
  })).toEqual({ preservedMedia: true, property: "fixture", rendered: "fixture" });
  await expect(player).toHaveAttribute("theme", "fixture");
});

test("uses hls-video for HLS and video for ordinary media", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/master.m3u8" controls muted playsinline></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    tag: element.media.localName,
    nativeControls: element.media.controls,
    themedControls: element.shadowRoot?.querySelector("[part=theme]")?.hasAttribute("controls"),
    muted: element.media.muted,
    playsInline: element.media.hasAttribute("playsinline"),
  }))).toEqual({ tag: "hls-video", nativeControls: false, themedControls: true, muted: true, playsInline: true });
  await player.evaluate((element: ChunkifyPlayer) => { element.muted = false; });
  expect(await player.evaluate((element: ChunkifyPlayer) => element.media.muted)).toBe(false);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);

  await player.evaluate((element: ChunkifyPlayer) => {
    element.src = "/tests/fixtures/media/video.mp4";
  });
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    tag: element.media.localName,
    source: new URL(element.media.currentSrc || element.media.src).pathname,
  }))).toEqual({ tag: "video", source: "/tests/fixtures/media/video.mp4" });
});

test("an explicit type plays an extensionless HLS URL and can switch back to automatic detection", async ({ page }) => {
  await page.route("**/tests/fixtures/media/manifest", async (route) => {
    const source = new URL("/tests/fixtures/media/master.m3u8", route.request().url()).href;
    await route.fulfill({ response: await route.fetch({ url: source }), contentType: "application/vnd.apple.mpegurl" });
  });
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/manifest" type="application/vnd.apple.mpegurl" muted></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime)).toBeGreaterThan(0.1);
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    type: element.type, tag: element.media.localName,
  }))).toEqual({ type: "application/vnd.apple.mpegurl", tag: "hls-video" });

  await player.evaluate((element: ChunkifyPlayer) => { element.type = null; });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.localName)).toBe("video");
  await player.evaluate((element: ChunkifyPlayer) => { element.type = "application/x-mpegURL"; });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.localName)).toBe("hls-video");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
});

test("caps hls.js auto quality by default and allows opting out", async ({ page }) => {
  const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
  test.skip(!hlsJsSupported, "This browser uses native HLS playback");

  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/master.m3u8"
      style="display:block;width:160px;height:90px"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const capEnabled = () => player.evaluate((element: ChunkifyPlayer) => {
    const media = element.media as HTMLVideoElement & { api?: { capLevelToPlayerSize: boolean } };
    return media.api?.capLevelToPlayerSize ?? false;
  });
  await expect.poll(capEnabled).toBe(true);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
    .toBeGreaterThanOrEqual(2);

  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const media = element.media as HTMLVideoElement & {
      api?: { capLevelToPlayerSize: boolean };
      config?: { capLevelToPlayerSize?: boolean };
    };
    element.setAttribute("cap-rendition-to-player-size", "false");
    return {
      property: element.capRenditionToPlayerSize,
      config: media.config?.capLevelToPlayerSize,
      live: media.api?.capLevelToPlayerSize,
      sameMedia: element.media === media,
    };
  })).toEqual({ property: false, config: false, live: false, sameMedia: true });

  await player.evaluate((element: ChunkifyPlayer) => {
    element.src = "/tests/fixtures/media/video.mp4";
    element.src = "/tests/fixtures/media/master.m3u8";
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
    const media = element.media as HTMLVideoElement & { api?: { capLevelToPlayerSize: boolean } };
    return media.api?.capLevelToPlayerSize;
  })).toBe(false);

  await player.evaluate((element: ChunkifyPlayer) => { element.capRenditionToPlayerSize = true; });
  await expect(player).not.toHaveAttribute("cap-rendition-to-player-size");
  await expect.poll(capEnabled).toBe(true);
});

test("contains HLS and MP4 media by default and supports fit overrides", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/master.m3u8"
      style="display:block;width:320px;height:180px"
    ></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const mediaSizing = () => player.evaluate((element: ChunkifyPlayer) => ({
    tag: element.media.localName,
    fit: getComputedStyle(element.media).objectFit,
    position: getComputedStyle(element.media).objectPosition,
  }));

  await expect.poll(mediaSizing).toEqual({ tag: "hls-video", fit: "contain", position: "50% 50%" });
  await player.evaluate((element: ChunkifyPlayer) => {
    element.src = "/tests/fixtures/media/video.mp4";
  });
  await expect.poll(mediaSizing).toEqual({ tag: "video", fit: "contain", position: "50% 50%" });

  await player.evaluate((element: ChunkifyPlayer) => {
    element.style.setProperty("--media-object-fit", "cover");
    element.style.setProperty("--media-object-position", "25% 75%");
  });
  await expect.poll(mediaSizing).toEqual({ tag: "video", fit: "cover", position: "25% 75%" });
  await player.evaluate((element: ChunkifyPlayer) => {
    element.src = "/tests/fixtures/media/master.m3u8";
  });
  await expect.poll(mediaSizing).toEqual({ tag: "hls-video", fit: "cover", position: "25% 75%" });
});

test("provides portrait and landscape aspect-ratio presets", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player aspect-ratio="portrait"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const sizing = () => player.evaluate((element: ChunkifyPlayer) => ({
    attribute: element.getAttribute("aspect-ratio"),
    property: element.aspectRatio,
    computed: getComputedStyle(element).aspectRatio,
  }));

  await expect.poll(sizing).toEqual({
    attribute: "portrait",
    property: "portrait",
    computed: "9 / 16",
  });
  await player.evaluate((element: ChunkifyPlayer) => {
    element.aspectRatio = "landscape";
  });
  await expect.poll(sizing).toEqual({
    attribute: "landscape",
    property: "landscape",
    computed: "16 / 9",
  });
  await player.evaluate((element: ChunkifyPlayer) => {
    element.setAttribute("aspect-ratio", "square");
  });
  await expect.poll(sizing).toEqual({ attribute: "square", property: null, computed: "auto" });
  await player.evaluate((element: ChunkifyPlayer) => {
    element.removeAttribute("aspect-ratio");
    element.style.aspectRatio = "4 / 5";
    element.setAttribute("aspect-ratio", "portrait");
  });
  await expect.poll(sizing).toEqual({
    attribute: "portrait",
    property: "portrait",
    computed: "4 / 5",
  });
});

test("reflects standard video options and forwards media events", async ({ page }) => {
  await page.evaluate(() => {
    const player = document.createElement("chunkify-player");
    Object.assign(player, {
      src: "/tests/fixtures/media/video.mp4",
      poster: "/tests/fixtures/media/poster.jpg",
      preload: "auto",
      crossOrigin: "anonymous",
      controls: true,
      muted: true,
    });
    player.addEventListener("loadedmetadata", () => { player.dataset.loaded = "true"; });
    document.body.append(player);
  });
  const player = page.locator("chunkify-player");
  await expect(player).toHaveAttribute("data-loaded", "true");
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    src: new URL(element.media.currentSrc || element.media.src).pathname,
    poster: new URL(element.media.poster).pathname,
    preload: element.media.preload,
    crossOrigin: element.media.crossOrigin,
    nativeControls: element.media.controls,
    themedControls: element.shadowRoot?.querySelector("[part=theme]")?.hasAttribute("controls"),
    muted: element.media.muted,
  }))).toEqual({
    src: "/tests/fixtures/media/video.mp4",
    poster: "/tests/fixtures/media/poster.jpg",
    preload: "auto",
    crossOrigin: "anonymous",
    nativeControls: false,
    themedControls: true,
    muted: true,
  });
  await player.evaluate((element: ChunkifyPlayer) => { element.muted = false; });
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    hostMuted: element.muted,
    mediaMuted: element.media.muted,
  }))).toEqual({ hostMuted: false, mediaMuted: false });
});

test("maps public colors to Media Chrome and exposes CSS parts", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<style>
      chunkify-player { border-radius: 18px; }
      chunkify-player::part(theme) {
        --media-primary-color: rgb(1, 2, 3);
        --media-range-bar-color: rgb(196, 181, 253);
      }
    </style><chunkify-player controls
      primary-color="rgb(112, 12, 212)"
      secondary-color="rgb(187, 17, 17)"
      accent-color="rgb(207, 38, 38)"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot?.querySelector("[part=theme]");
    const themeStyle = theme ? getComputedStyle(theme) : null;
    return {
      radius: getComputedStyle(element).borderRadius,
      primary: themeStyle?.getPropertyValue("--media-primary-color").trim(),
      secondary: themeStyle?.getPropertyValue("--media-secondary-color").trim(),
      accent: themeStyle?.getPropertyValue("--media-accent-color").trim(),
      rangeBar: themeStyle?.getPropertyValue("--media-range-bar-color").trim(),
      mediaPart: element.media.getAttribute("part"),
      themePart: theme?.getAttribute("part"),
    };
  })).toEqual({
    radius: "18px",
    primary: "rgb(1, 2, 3)",
    secondary: "rgb(187, 17, 17)",
    accent: "rgb(207, 38, 38)",
    rangeBar: "rgb(196, 181, 253)",
    mediaPart: "media",
    themePart: "theme",
  });

  await player.evaluate((element: ChunkifyPlayer) => { element.primaryColor = null; });
  await expect(player).not.toHaveAttribute("primary-color");
  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot?.querySelector<HTMLElement>("[part=theme]");
    return theme?.style.getPropertyValue("--media-primary-color");
  })).toBe("");
});

test("the bundled theme supports player-level control visibility variables", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls
      style="display:block;width:800px;height:450px"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot?.querySelector("[part=theme]");
    return theme?.shadowRoot?.querySelector("media-controller")?.hasAttribute("breakpointsm");
  })).toBe(true);

  const displayedControls = async () => player.evaluate((element: ChunkifyPlayer) => {
    const root = element.shadowRoot?.querySelector("[part=theme]")?.shadowRoot;
    const displays = (selector: string) => Array.from(root?.querySelectorAll<HTMLElement>(selector) ?? [])
      .map((control) => getComputedStyle(control).display);
    return {
      play: displays("media-play-button"),
      mute: displays("media-mute-button"),
      captions: displays("media-captions-menu-button"),
      settings: displays("media-settings-menu-button"),
      pip: displays("media-pip-button"),
      fullscreen: displays("media-fullscreen-button"),
      airplay: displays("media-airplay-button"),
      cast: displays("media-cast-button"),
    };
  });

  await player.evaluate((element) => {
    for (const name of ["play", "mute", "captions", "settings", "pip", "fullscreen", "airplay", "cast"] as const) {
      element.style.setProperty(`--${name}-button`, "none");
    }
  });
  await expect.poll(displayedControls).toEqual({
    play: ["none", "none"],
    mute: ["none"],
    captions: ["none"],
    settings: ["none"],
    pip: ["none"],
    fullscreen: ["none"],
    airplay: ["none"],
    cast: ["none"],
  });

  await player.evaluate((element) => { element.style.width = "400px"; });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot?.querySelector("[part=theme]");
    return theme?.shadowRoot?.querySelector("media-controller")?.hasAttribute("breakpointsm");
  })).toBe(false);
  await expect.poll(displayedControls).toEqual({
    play: ["none", "none"],
    mute: ["none"],
    captions: ["none"],
    settings: ["none"],
    pip: ["none"],
    fullscreen: ["none"],
    airplay: ["none"],
    cast: ["none"],
  });
});

test("lays out the default theme as a full-width progress bar above one control row", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls muted
      style="display:block;width:800px;height:450px" src="/tests/fixtures/media/video.mp4"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
    .toBeGreaterThanOrEqual(1);
  const layout = () => player.evaluate((element: ChunkifyPlayer) => {
    const root = element.shadowRoot!.querySelector("[part=theme]")!.shadowRoot!;
    const controller = root.querySelector("media-controller")!.getBoundingClientRect();
    const range = root.querySelector("media-time-range")!;
    const bounds = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
    const bar = bounds("media-control-bar");
    const track = range.shadowRoot!.querySelector("#track")!;
    const thumb = range.shadowRoot!.querySelector("#thumb")!;
    return {
      rangeWidth: range.getBoundingClientRect().width,
      rangeAboveBar: range.getBoundingClientRect().bottom <= bar.top,
      barHeight: bar.height,
      barBottomGap: controller.bottom - bar.bottom,
      playLeft: bounds("media-control-bar media-play-button").left - controller.left,
      timeAfterPlay: bounds("media-time-display").left >= bounds("media-control-bar media-play-button").right,
      fullscreenRight: controller.right - bounds("media-fullscreen-button").right,
      buttonBackground: getComputedStyle(root.querySelector("media-control-bar media-play-button")!).backgroundColor,
      barBackground: getComputedStyle(root.querySelector("media-control-bar")!).backgroundColor,
      gradient: getComputedStyle(root.querySelector(".player-gradient-bottom")!).backgroundImage,
      trackHeight: Math.round(track.getBoundingClientRect().height),
      thumbWidth: Math.round(thumb.getBoundingClientRect().width),
      played: getComputedStyle(range.shadowRoot!.querySelector("#progress")!).backgroundColor,
    };
  });
  await page.mouse.move(0, 0);
  await expect.poll(layout).toMatchObject({
    rangeWidth: 800,
    rangeAboveBar: true,
    barHeight: 40,
    barBottomGap: 2,
    playLeft: 8,
    timeAfterPlay: true,
    fullscreenRight: 8,
    buttonBackground: "rgba(0, 0, 0, 0)",
    barBackground: "rgba(0, 0, 0, 0)",
    gradient: "linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.77))",
    trackHeight: 2,
    thumbWidth: 0,
    played: "rgb(255, 255, 255)",
  });

  const range = (await player.locator("media-time-range").boundingBox())!;
  await page.mouse.move(range.x + range.width / 2, range.y + range.height / 2);
  await expect.poll(layout).toMatchObject({ trackHeight: 4, thumbWidth: 16 });

  await player.evaluate((element: ChunkifyPlayer) => { element.accentColor = "rgb(207, 38, 38)"; });
  await expect.poll(layout).toMatchObject({ played: "rgb(207, 38, 38)" });
});

test("shows the centered play button only before the first play", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls muted playsinline loop
      style="width:800px;aspect-ratio:16/9" src="/tests/fixtures/media/video.mp4"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const centered = player.locator("[slot=centered-chrome] media-play-button");
  await expect(centered).toBeVisible();
  expect((await centered.boundingBox())!.width).toBe(56);
  // The triangle sits about 1px right of center, which reads as optically centered.
  const glyphOffset = await centered.evaluate((button) => {
    const svg = Array.from(button.querySelectorAll("svg")).find((icon) => icon.getBoundingClientRect().width > 0)!;
    const box = svg.getBBox();
    const icon = svg.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    const scale = icon.width / svg.viewBox.baseVal.width;
    return {
      x: icon.left + (box.x + box.width / 2) * scale - (bounds.left + bounds.width / 2),
      y: icon.top + (box.y + box.height / 2) * scale - (bounds.top + bounds.height / 2),
    };
  });
  expect(glyphOffset.x).toBeGreaterThanOrEqual(0);
  expect(glyphOffset.x).toBeLessThanOrEqual(1.5);
  expect(Math.abs(glyphOffset.y)).toBeLessThan(0.5);
  const centeredStyle = () => centered.evaluate((button) => ({
    background: getComputedStyle(button).backgroundColor,
    width: Math.round(button.getBoundingClientRect().width),
  }));
  expect(await centeredStyle()).toEqual({ background: "rgba(0, 0, 0, 0.5)", width: 56 });
  await centered.hover();
  await expect.poll(centeredStyle).toEqual({ background: "rgba(0, 0, 0, 0.7)", width: 60 });
  await centered.click();
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(false);
  await expect(centered).toBeHidden();
  await player.locator("media-control-bar media-play-button").click();
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(true);
  await expect(centered).toBeHidden();
  await expect(player.locator("media-control-bar")).toBeVisible();
});

test.describe("on touch screens", () => {
  test.skip(({ browserName }) => browserName === "firefox", "Firefox cannot emulate a mobile device");
  test.use({ hasTouch: true, isMobile: true });

  test("brings the centered play button back while paused", async ({ page }) => {
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);
    await page.evaluate(() => {
      document.body.innerHTML = `<chunkify-player controls muted playsinline loop
        style="width:800px;aspect-ratio:16/9" src="/tests/fixtures/media/video.mp4"></chunkify-player>`;
    });
    const player = page.locator("chunkify-player");
    const centered = player.locator("[slot=centered-chrome] media-play-button");
    await centered.click();
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(false);
    await expect(centered).toBeHidden();
    await player.evaluate((element: ChunkifyPlayer) => element.media.pause());
    await expect(centered).toBeVisible();
    await centered.click();
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(false);
    await expect(centered).toBeHidden();
  });
});

for (const width of [200, 320, 800]) {
  test(`keeps one control row with touch-sized buttons at ${width}px`, async ({ page }) => {
    await page.evaluate((width) => {
      document.body.innerHTML = `<chunkify-player controls muted
        style="display:block;width:${width}px;aspect-ratio:16/9" src="/tests/fixtures/media/video.mp4">
        <track kind="captions" srclang="en" label="English" src="/tests/fixtures/media/captions-en.vtt" />
      </chunkify-player>`;
    }, width);
    const player = page.locator("chunkify-player");
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
      const root = element.shadowRoot!.querySelector("[part=theme]")!.shadowRoot!;
      const visible = Array.from(root.querySelectorAll<HTMLElement>("media-control-bar > *, .volume > *"))
        .filter((control) => control.getBoundingClientRect().width > 0);
      const buttons = visible.filter((control) => control.classList.contains("control-button"));
      const tops = new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
      return {
        rows: tops.size,
        sizes: [...new Set(buttons.map((button) => `${button.offsetWidth}x${button.offsetHeight}`))],
        time: visible.some((control) => control.localName === "media-time-display"),
        captions: visible.some((control) => control.localName === "media-captions-menu-button"),
        fullscreen: visible.some((control) => control.localName === "media-fullscreen-button"),
      };
    })).toEqual({
      rows: 1,
      sizes: ["36x36"],
      time: width >= 600,
      captions: width >= 240,
      fullscreen: true,
    });
  });
}

test("hides the progress bar and time for live streams", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls muted
      style="width:800px;aspect-ratio:16/9" src="/tests/fixtures/media/live.m3u8"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect(player.locator("media-controller")).toHaveAttribute("mediastreamtype", "live");
  await expect(player.locator("media-time-range")).toBeHidden();
  await expect(player.locator("media-time-display")).toBeHidden();
  await expect(player.locator("media-control-bar media-play-button")).toBeVisible();
});

for (const theme of ["default", "classic"]) test(`keeps the ${theme} theme's timeline while a playlist is growing`, async ({ page }) => {
  // Serve six more seconds once the player has read the first version of the playlist.
  let complete = false;
  await page.route("**/media/event.m3u8", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    await route.fulfill({
      response,
      body: complete ? `${body}#EXT-X-DISCONTINUITY\n${["00", "01", "02"]
        .map((index) => `#EXTINF:2.000000,\nsegment${index}.m4s\n`).join("")}#EXT-X-ENDLIST\n` : body,
    });
  });
  await page.evaluate((theme) => {
    document.body.innerHTML = `<chunkify-player controls muted theme="${theme}"
      style="display:block;width:800px;height:450px" src="/tests/fixtures/media/event.m3u8"></chunkify-player>`;
  }, theme);
  const player = page.locator("chunkify-player");
  const controller = player.locator("media-controller");
  const range = player.locator("media-time-range");
  const time = player.locator("media-time-display");
  await expect(controller).toHaveAttribute("mediastreamtype", "live");
  await expect(range).toBeVisible();
  await expect(time).toBeVisible();
  await expect(time).toContainText(/0:3\d/);

  // Seek through the timeline before the playlist ends.
  const box = (await range.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
    .toBeGreaterThan(10);

  complete = true;
  await expect(controller).toHaveAttribute("mediastreamtype", "on-demand", { timeout: 15_000 });
  await expect(range).toBeVisible();
  await expect(time).toBeVisible();
  await expect(time).toContainText(/0:4\d/);
});

test("updates the timeline when the source changes between growing and live playlists", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls muted
      style="width:800px;aspect-ratio:16/9" src="/tests/fixtures/media/event.m3u8"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const range = player.locator("media-time-range");
  const controller = player.locator("media-controller");
  await expect(controller).toHaveAttribute("mediastreamtype", "live");
  await expect(range).toBeVisible();
  await player.evaluate((element: ChunkifyPlayer) => { element.src = "/tests/fixtures/media/live.m3u8"; });
  await expect(range).toBeHidden();
  await player.evaluate((element: ChunkifyPlayer) => { element.src = "/tests/fixtures/media/event.m3u8"; });
  await expect(controller).toHaveAttribute("mediastreamtype", "live");
  await expect(range).toBeVisible();
});

test("keeps the classic theme available by name", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls theme="classic"
      style="display:block;width:800px;height:450px"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const root = element.shadowRoot!.querySelector("[part=theme]")!.shadowRoot!;
    const bar = root.querySelector("media-control-bar")!;
    return {
      theme: element.theme,
      radius: getComputedStyle(bar).borderRadius,
      rangeInBar: Boolean(bar.querySelector("media-time-range")),
      smallButtons: root.querySelectorAll(".small-button").length > 0,
    };
  })).toEqual({ theme: "classic", radius: "9999px", rangeInBar: true, smallButtons: true });
});

for (const source of ["master.m3u8", "video.mp4"] as const) {
  for (const width of [320, 800]) {
    test(`changes playback speed in ${source} at ${width}px`, async ({ page }) => {
      await page.evaluate(({ source, width }) => {
        document.body.innerHTML = `<chunkify-player controls muted playsinline
          style="width:${width}px;aspect-ratio:16/9"
          src="/tests/fixtures/media/${source}"></chunkify-player>`;
        const player = document.querySelector("chunkify-player")!;
        player.addEventListener("ratechange", () => {
          player.dataset.rate = String(player.media.playbackRate);
        });
      }, { source, width });
      const player = page.locator("chunkify-player");
      const button = player.locator("media-settings-menu-button");
      const menu = player.locator("chunkify-settings-menu");
      const speedMenu = player.locator("chunkify-playback-rate-menu");
      const slider = speedMenu.getByRole("slider", { name: "Playback speed" });
      await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
        .toBeGreaterThanOrEqual(source === "video.mp4" ? 1 : 2);
      await expect(button).toBeVisible();
      expect((await button.boundingBox())!.width).toBe(36);
      await expect(menu).toBeHidden();
      await button.click();
      await expect(menu).toBeVisible();
      await expect(slider).toBeHidden();
      await menu.getByRole("menuitem", { name: /Playback speed/ }).click();
      await expect(slider).toBeFocused();
      await expect(slider).toHaveValue("1");

      await waitForMenuAnimation(menu);
      const playerBounds = await player.boundingBox();
      const menuBounds = await menu.boundingBox();
      expect(menuBounds!.y).toBeGreaterThanOrEqual(playerBounds!.y);
      expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(playerBounds!.y + playerBounds!.height);
      expect(menuBounds!.x).toBeGreaterThanOrEqual(playerBounds!.x);
      expect(menuBounds!.x + menuBounds!.width).toBeLessThanOrEqual(playerBounds!.x + playerBounds!.width);

      // Use actual pointer coordinates: WebKit's locator hit test stops at the nested shadow host.
      const pointerBounds = await slider.boundingBox();
      await page.mouse.click(pointerBounds!.x + pointerBounds!.width / 2, pointerBounds!.y + pointerBounds!.height / 2);
      await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(1.25);
      await expect(player).toHaveAttribute("data-rate", "1.25");
      await expect(slider).toHaveAttribute("aria-valuetext", "1.25×");
      await expect(speedMenu).toBeVisible();
      await page.mouse.down();
      await page.mouse.move(pointerBounds!.x + pointerBounds!.width - 10,
        pointerBounds!.y + pointerBounds!.height / 2, { steps: 5 });
      await page.mouse.up();
      await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(2);
      await speedMenu.getByRole("button", { name: "Reset playback speed" }).click();
      await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(1);
      await expect(slider).toHaveValue("1");
      await slider.press("ArrowRight");
      await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(1.05);

      await player.evaluate((element: ChunkifyPlayer) => { element.media.playbackRate = 1.5; });
      await expect(slider).toHaveValue("1.5");
      await expect(speedMenu.locator("output")).toHaveText("1.5×");
      await speedMenu.getByRole("button", { name: "Back to previous menu" }).click();
      await expect(speedMenu).toBeHidden();
      await expect(menu.locator("[slot=description]")).toHaveText("1.5×");
      await expect(menu).toBeVisible();
      await menu.getByRole("menuitem", { name: /Playback speed/ }).click();
      await expect(slider).toHaveValue("1.5");
      await player.evaluate((element: ChunkifyPlayer) => { element.controls = false; });
      await expect(button).toBeHidden();
      await expect(menu).toBeHidden();
      await expect(slider).toBeHidden();
    });
  }
}

test("operates the playback speed menu with the keyboard", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls muted
      style="width:800px;aspect-ratio:16/9" src="/tests/fixtures/media/video.mp4"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const button = player.locator("media-settings-menu-button");
  const menu = player.locator("chunkify-settings-menu");
  const speedMenu = player.locator("chunkify-playback-rate-menu");
  const item = menu.getByRole("menuitem", { name: /Playback speed/ });
  const slider = speedMenu.getByRole("slider", { name: "Playback speed" });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
    .toBeGreaterThanOrEqual(1);
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(item).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item).toBeFocused();
  await expect(item).toContainText("Normal");
  await page.keyboard.press("Enter");
  await expect(slider).toBeFocused();
  await page.keyboard.press("End");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(2);
  await page.keyboard.press("Home");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(0.5);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.playbackRate)).toBe(0.55);
  expect(await player.evaluate((element: ChunkifyPlayer) => element.media.currentTime)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(speedMenu).toBeHidden();
  await expect(menu).toBeVisible();
  await expect(item).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
});

for (const width of [480, 560, 800, 1200]) {
  test(`opens settings just above the gear at ${width}px`, async ({ page }) => {
    await page.evaluate((width) => {
      document.body.innerHTML = `<chunkify-player controls muted
        style="width:${width}px;aspect-ratio:16/9" src="/tests/fixtures/media/video.mp4"></chunkify-player>`;
    }, width);
    const player = page.locator("chunkify-player");
    const button = player.locator("media-settings-menu-button");
    const menu = player.locator("chunkify-settings-menu");
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
      .toBeGreaterThanOrEqual(1);
    const gapToGear = async () => {
      await waitForMenuAnimation(menu);
      const buttonBounds = (await button.boundingBox())!;
      const menuBounds = (await menu.boundingBox())!;
      return buttonBounds.y - (menuBounds.y + menuBounds.height);
    };
    await button.click();
    await expect(menu).toBeVisible();
    const mainGap = await gapToGear();
    expect(mainGap).toBeGreaterThanOrEqual(0);
    expect(mainGap).toBeLessThanOrEqual(8);
    await menu.getByRole("menuitem", { name: /Playback speed/ }).click();
    await expect(player.locator("chunkify-playback-rate-menu")).toBeVisible();
    const speedGap = await gapToGear();
    expect(speedGap).toBeGreaterThanOrEqual(0);
    expect(speedGap).toBeLessThanOrEqual(8);
  });
}

for (const [width, height] of [[480, 230], [800, 240]]) {
  test(`slides settings down to fit a short ${width}x${height} player`, async ({ page }) => {
    const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
    test.skip(!hlsJsSupported, "This browser uses native HLS playback");
    await page.evaluate(({ width, height }) => {
      document.body.innerHTML = `<chunkify-player controls muted
        style="width:${width}px;height:${height}px" src="/tests/fixtures/media/quality/master.m3u8"></chunkify-player>`;
    }, { width, height });
    const player = page.locator("chunkify-player");
    const button = player.locator("media-settings-menu-button");
    const menu = player.locator("chunkify-settings-menu");
    const quality = player.locator("chunkify-rendition-menu");
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
      .toBeGreaterThanOrEqual(2);
    await button.click();
    await menu.getByRole("menuitem", { name: /^Quality/ }).click();
    await expect(quality).toBeVisible();
    await waitForMenuAnimation(menu);
    const playerBounds = (await player.boundingBox())!;
    const buttonBounds = (await button.boundingBox())!;
    const menuBounds = (await menu.boundingBox())!;
    // Too tall to fit above the gear, so it slides down to the 12px margin instead of leaving the player.
    expect(menuBounds.y + menuBounds.height).toBeGreaterThan(buttonBounds.y);
    expect(menuBounds.y - playerBounds.y).toBeCloseTo(12, 0);
    expect(playerBounds.y + playerBounds.height - (menuBounds.y + menuBounds.height)).toBeGreaterThanOrEqual(12 - 0.5);
    // Sliding keeps every quality option visible without scrolling.
    expect(await quality.evaluate((element) => {
      const list = element.shadowRoot!.querySelector<HTMLElement>("slot:not([name])")!;
      return list.scrollHeight - list.clientHeight;
    })).toBeLessThanOrEqual(1);
  });
}

for (const width of [320, 480, 800]) {
  test(`opening settings submenus never scrolls the player at ${width}px`, async ({ page }) => {
    const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
    test.skip(!hlsJsSupported, "This browser uses native HLS playback");
    await page.evaluate((width) => {
      document.body.innerHTML = `<chunkify-player controls muted
        style="width:${width}px;aspect-ratio:16/9" src="/tests/fixtures/media/quality/master.m3u8">
        <track kind="captions" srclang="en" label="English" src="/tests/fixtures/media/captions-en.vtt" />
      </chunkify-player>`;
    }, width);
    const player = page.locator("chunkify-player");
    const button = player.locator("media-settings-menu-button");
    const menu = player.locator("chunkify-settings-menu");
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
      .toBeGreaterThanOrEqual(2);
    const scrollOffsets = () => player.evaluate((element: ChunkifyPlayer) => {
      const theme = element.shadowRoot!.querySelector("media-theme")!.shadowRoot!;
      const controller = theme.querySelector("media-controller")!;
      const settings = theme.querySelector("chunkify-settings-menu")!;
      return [controller.scrollTop, controller.scrollLeft, settings.scrollTop, settings.scrollLeft];
    });
    for (const name of [/^Playback speed/, /^Quality/, /^Subtitles/]) {
      // Pick the submenu while the menu is still animating open, when focus used to scroll the player.
      await button.click();
      await menu.getByRole("menuitem", { name }).click();
      await waitForMenuAnimation(menu);
      expect(await scrollOffsets()).toEqual([0, 0, 0, 0]);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
  });
}

for (const width of [320, 800]) {
  test(`forces quality and restores Auto at ${width}px`, async ({ page }) => {
    const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
    test.skip(!hlsJsSupported, "This browser uses native HLS playback");
    await page.evaluate((width) => {
      document.body.innerHTML = `<chunkify-player controls muted playsinline loop
        style="width:${width}px;aspect-ratio:16/9"
        src="/tests/fixtures/media/quality/master.m3u8"></chunkify-player>`;
    }, width);
    const player = page.locator("chunkify-player");
    const settings = player.locator("chunkify-settings-menu");
    const quality = player.locator("chunkify-rendition-menu");
    const qualityRow = settings.getByRole("menuitem", { name: /^Quality/ });
    const openQuality = async () => {
      if (!await settings.isVisible()) await player.locator("media-settings-menu-button").click();
      await qualityRow.click();
      await waitForMenuAnimation(settings);
    };
    const engineState = () => player.evaluate((element: ChunkifyPlayer) => {
      const media = element.media as HTMLVideoElement & {
        api?: { autoLevelEnabled: boolean; manualLevel: number; capLevelToPlayerSize: boolean };
      };
      return { auto: media.api?.autoLevelEnabled, level: media.api?.manualLevel,
        capped: media.api?.capLevelToPlayerSize, height: media.videoHeight };
    });
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
    await player.evaluate((element: ChunkifyPlayer) => element.media.play());
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
      (element.media as HTMLVideoElement & { api: { nextLevel: number } }).api.nextLevel)).toBeGreaterThanOrEqual(0);
    await player.evaluate((element: ChunkifyPlayer) => element.media.pause());
    const currentAuto = await player.evaluate((element: ChunkifyPlayer) => {
      const media = element.media as HTMLVideoElement & {
        api: { nextLevel: number; levels: { height: number }[] };
      };
      return { index: media.api.nextLevel, height: media.api.levels[media.api.nextLevel]!.height };
    });
    await openQuality();
    await quality.getByRole("menuitemradio", { name: new RegExp(`^${currentAuto.height}p`) }).click();
    await expect.poll(engineState).toMatchObject({ auto: false, level: currentAuto.index });
    expect(await player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(true);
    // Change the pending manual level, then choose the still-buffered rendition again.
    await openQuality();
    await quality.getByRole("menuitemradio", { name: "2160p 4K", exact: true }).click();
    await expect.poll(engineState).toMatchObject({ auto: false, level: 2 });
    await openQuality();
    await quality.getByRole("menuitemradio", { name: new RegExp(`^${currentAuto.height}p`) }).click();
    await expect.poll(engineState).toMatchObject({ auto: false, level: currentAuto.index });
    await openQuality();
    await quality.getByRole("menuitemradio", { name: /^Auto/ }).click();
    await expect.poll(engineState).toMatchObject({ auto: true });
    await player.evaluate((element: ChunkifyPlayer) => element.media.play());
    await openQuality();
    await expect(quality.getByRole("menuitemradio")).toHaveText(["2160p 4K", "720p HD", "144p", /Auto/]);
    const playerBounds = (await player.boundingBox())!;
    const menuBounds = (await settings.boundingBox())!;
    expect(menuBounds.y).toBeGreaterThanOrEqual(playerBounds.y);
    expect(menuBounds.y + menuBounds.height).toBeLessThanOrEqual(playerBounds.y + playerBounds.height);
    await quality.getByRole("menuitemradio", { name: "2160p 4K", exact: true }).click();
    await expect.poll(engineState, { timeout: 10_000 }).toMatchObject({ auto: false, level: 2, capped: true, height: 2160 });
    await openQuality();
    await expect(quality.getByRole("menuitemradio", { name: "2160p 4K", exact: true })).toHaveAttribute("aria-checked", "true");
    await quality.getByRole("menuitemradio", { name: "720p HD", exact: true }).click();
    await expect.poll(engineState, { timeout: 10_000 }).toMatchObject({ auto: false, level: 1, height: 720 });
    await openQuality();
    await quality.getByRole("menuitemradio", { name: /^Auto/ }).click();
    await expect.poll(engineState).toMatchObject({ auto: true, capped: true });
    await expect.poll(async () => {
      const height = await player.evaluate((element: ChunkifyPlayer) =>
        Math.min(element.media.videoWidth, element.media.videoHeight));
      const description = await qualityRow.evaluate((element) =>
        element.shadowRoot!.querySelector('slot[name="description"] > span')?.textContent);
      const badge = height >= 2160 ? " 4K" : height >= 720 ? " HD" : "";
      return description === `Auto (${height}p)${badge}`;
    }).toBe(true);
    await qualityRow.press("Escape");
    await expect(settings).toBeHidden();
    await player.evaluate((element: ChunkifyPlayer) => { element.src = "/tests/fixtures/media/video.mp4"; });
    await player.locator("media-settings-menu-button").click();
    await expect(qualityRow).toBeHidden();
    await expect(settings.getByRole("menuitem", { name: /Subtitles/ })).toBeHidden();
  });
}

test("keeps the open quality menu usable when the player is resized", async ({ page }) => {
  const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
  test.skip(!hlsJsSupported, "This browser uses native HLS playback");
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls muted
      style="width:320px;aspect-ratio:16/9"
      src="/tests/fixtures/media/quality/master.m3u8"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const settings = player.locator("chunkify-settings-menu");
  const quality = player.locator("chunkify-rendition-menu");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  await player.locator("media-settings-menu-button").click();
  await settings.getByRole("menuitem", { name: /^Quality/ }).click();
  for (const width of [320, 800, 320]) {
    await player.evaluate((element, width) => { element.style.width = `${width}px`; }, width);
    await waitForMenuAnimation(settings);
    const playerBounds = (await player.boundingBox())!;
    const menuBounds = (await settings.boundingBox())!;
    expect(menuBounds.y).toBeGreaterThanOrEqual(playerBounds.y);
    expect(menuBounds.y + menuBounds.height).toBeLessThanOrEqual(playerBounds.y + playerBounds.height);
    expect(menuBounds.x).toBeGreaterThanOrEqual(playerBounds.x);
    expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(playerBounds.x + playerBounds.width);
    for (const name of [/^Auto/, /^2160p/]) {
      const option = quality.getByRole("menuitemradio", { name });
      await option.scrollIntoViewIfNeeded();
      // Fractional item heights can leave less than a pixel clipped after scrolling.
      await expect(option).toBeInViewport({ ratio: 0.95 });
    }
  }
  await quality.getByRole("menuitemradio", { name: /^2160p/ }).click();
  await expect(quality).toBeHidden();
  await expect(settings.getByRole("menuitem", { name: /^Quality/ })).toHaveAccessibleName(/2160p.*4K/);
  expect(await player.evaluate((element: ChunkifyPlayer) => element.media.paused)).toBe(true);
});

for (const source of ["master.m3u8", "video.mp4"] as const) {
  test(`keeps settings subtitles and the captions button in sync for ${source}`, async ({ page }) => {
    await page.evaluate((source) => {
      document.body.innerHTML = `<chunkify-player controls muted style="width:320px;aspect-ratio:16/9"
        src="/tests/fixtures/media/${source}">
        <track kind="captions" srclang="en" label="English" src="/tests/fixtures/media/captions-en.vtt">
        <track kind="subtitles" srclang="fr" label="Français" src="/tests/fixtures/media/captions-fr.vtt">
      </chunkify-player>`;
    }, source);
    const player = page.locator("chunkify-player");
    const settings = player.locator("chunkify-settings-menu");
    const subtitles = settings.locator("media-captions-menu");
    const captions = player.locator("#captions-menu");
    const subtitleRow = settings.getByRole("menuitem", { name: /^Subtitles/ });
    const showing = () => player.evaluate((element: ChunkifyPlayer) =>
      Array.from(element.media.textTracks).filter((track) => track.mode === "showing").map((track) => track.label));
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
      .toBeGreaterThanOrEqual(source === "video.mp4" ? 1 : 2);
    await player.locator("media-settings-menu-button").click();
    await subtitleRow.click();
    await subtitles.getByRole("menuitemradio", { name: "Français", exact: true }).click();
    await expect.poll(showing).toEqual(["Français"]);
    await subtitleRow.press("Escape");
    await expect(settings).toBeHidden();
    await player.locator("media-captions-menu-button").click();
    await expect(captions.getByRole("menuitemradio", { name: "Français", exact: true })).toHaveAttribute("aria-checked", "true");
    await captions.getByRole("menuitemradio", { name: "English", exact: true }).click();
    await expect.poll(showing).toEqual(["English"]);
    await player.locator("media-settings-menu-button").click();
    await expect(subtitleRow).toHaveAccessibleName(/Subtitles.*English/);
    await subtitleRow.click();
    await expect(subtitles.getByRole("menuitemradio", { name: "English", exact: true })).toHaveAttribute("aria-checked", "true");
    await subtitles.getByRole("menuitemradio", { name: "Off", exact: true }).click();
    await expect.poll(showing).toEqual([]);
    await subtitleRow.press("Escape");
    await expect(settings).toBeHidden();
    await player.locator("media-captions-menu-button").click();
    await expect(captions.getByRole("menuitemradio", { name: "Off", exact: true })).toHaveAttribute("aria-checked", "true");
  });
}

test("disables automatic live seeking by default and supports an explicit opt-in", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = "<chunkify-player></chunkify-player>";
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => ({
    property: element.autoSeekToLive,
    controller: element.shadowRoot?.querySelector("[part=theme]")
      ?.shadowRoot?.querySelector("media-controller")?.hasAttribute("noautoseektolive"),
  }))).toEqual({ property: false, controller: true });

  await player.evaluate((element: ChunkifyPlayer) => { element.autoSeekToLive = true; });
  await expect(player).toHaveAttribute("autoseektolive");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot?.querySelector("[part=theme]");
    return {
      property: element.autoSeekToLive,
      controller: theme?.shadowRoot?.querySelector("media-controller")
        ?.hasAttribute("noautoseektolive"),
    };
  })).toEqual({ property: true, controller: false });
});

for (const [autoSeekToLive, native] of [[false, false], [true, false], [false, true]] as const) test(`starts ${native ? "native " : ""}live HLS ${autoSeekToLive ? "near the live edge with opt-in" : "at the available beginning by default"}`, async ({ page, browserName }) => {
  test.skip(native && browserName !== "webkit", "Native HLS is only available in WebKit");

  if (native) {
    const supportsNativeHls = await page.evaluate(() => Boolean(
      document.createElement("video").canPlayType("application/vnd.apple.mpegurl"),
    ));
    test.skip(!supportsNativeHls, "This WebKit build does not support native HLS");
    await page.evaluate(async () => {
      const { Hls } = await import("hls-video-element");
      Hls.isSupported = () => false;
    });
  }

  await page.evaluate((autoSeekToLive) => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/live.m3u8" controls muted
      ${autoSeekToLive ? "autoseektolive" : ""}></chunkify-player>`;
  }, autoSeekToLive);
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
    .toBeGreaterThanOrEqual(2);
  const position = await player.evaluate((element: ChunkifyPlayer) => ({
    currentTime: element.media.currentTime,
    seekableStart: element.media.seekable.start(0),
    seekableEnd: element.media.seekable.end(0),
  }));
  expect(position.seekableEnd - position.seekableStart).toBeGreaterThan(native ? 4 : 8);
  if (autoSeekToLive) expect(position.currentTime - position.seekableStart).toBeGreaterThan(2);
  else expect(position.currentTime - position.seekableStart).toBeLessThan(2);

  if (autoSeekToLive) {
    await player.evaluate((element: ChunkifyPlayer) => {
      element.media.currentTime = element.media.seekable.start(0);
    });
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
      .toBeLessThan(position.seekableStart + 2);
    await player.locator("media-control-bar media-play-button").first()
      .evaluate((button: HTMLElement) => button.click());
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
      .toBeGreaterThan(position.seekableStart + 2);
  }

  if (!autoSeekToLive) {
    await player.locator("media-control-bar media-play-button").first()
      .evaluate((button: HTMLElement) => button.click());
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
      .toBeGreaterThan(position.currentTime + 0.25);
    const playing = await player.evaluate((element: ChunkifyPlayer) => ({
      currentTime: element.media.currentTime,
      readyState: element.media.readyState,
    }));
    expect(playing.readyState).toBeGreaterThanOrEqual(2);
    expect(playing.currentTime - position.seekableStart).toBeLessThan(2);
  }
});

for (const [preload, autoSeekToLive, native] of [
  ["none", false, false], ["none", true, false], ["metadata", false, false], ["none", false, true],
] as const) test(`starts a growing ${native ? "native " : ""}EVENT playlist with preload=${preload} ${autoSeekToLive ? "near the live edge with opt-in" : "at the beginning"}`, async ({ page, browserName }) => {
  test.skip(native && browserName !== "webkit", "Native HLS is only available in WebKit");
  if (native) {
    const supportsNativeHls = await page.evaluate(() => Boolean(
      document.createElement("video").canPlayType("application/vnd.apple.mpegurl"),
    ));
    test.skip(!supportsNativeHls, "This WebKit build does not support native HLS");
    await page.evaluate(async () => {
      const { Hls } = await import("hls-video-element");
      Hls.isSupported = () => false;
    });
  }

  // With preload="none", hls-video-element starts hls.js loading on the first Play,
  // after the playlist is known, which used to ignore the configured start position.
  await page.evaluate(([preload, autoSeekToLive]) => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/event.m3u8" preload="${preload}" controls muted
      ${autoSeekToLive ? "autoseektolive" : ""}></chunkify-player>`;
  }, [preload, autoSeekToLive] as const);
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => Boolean(element.media))).toBe(true);
  await player.locator("media-control-bar media-play-button").first()
    .evaluate((button: HTMLElement) => button.click());
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => (
    element.media.readyState >= 2 && !element.media.paused && element.media.seekable.length > 0
  ))).toBe(true);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.played.length))
    .toBeGreaterThan(0);

  const position = await player.evaluate((element: ChunkifyPlayer) => ({
    currentTime: element.media.currentTime,
    seekableStart: element.media.seekable.start(0),
    seekableEnd: element.media.seekable.end(0),
  }));
  expect(position.seekableEnd - position.seekableStart).toBeGreaterThan(native ? 20 : 30);
  if (autoSeekToLive) expect(position.currentTime - position.seekableStart).toBeGreaterThan(10);
  else expect(position.currentTime - position.seekableStart).toBeLessThan(2);
  await expect(player.locator("media-time-range")).toBeVisible();
});

test("restarts hls.js playback that stalls inside buffered media", async ({ page }) => {
  const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
  test.skip(!hlsJsSupported, "This browser uses native HLS playback");

  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player src="/tests/fixtures/media/master.m3u8" muted></chunkify-player>`;
    const errors: string[] = [];
    (window as typeof window & { playbackErrors: string[] }).playbackErrors = errors;
    document.querySelector("chunkify-player")!.addEventListener("playback-error", (event) => {
      errors.push((event as CustomEvent<{ code: string }>).detail.code);
    });
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => (
    element.media.readyState >= 3 && !element.media.seeking && element.media.currentTime > 0.5
  ))).toBe(true);

  // hls.js reports a stall without nudging when the playhead sits inside one buffered range.
  const reportStall = () => player.evaluate(async (element: ChunkifyPlayer) => {
    const { Hls } = await import("hls-video-element");
    const media = element.media as ChunkifyPlayer["media"] & { api: InstanceType<typeof Hls> };
    let seekedTo: number | null = null;
    const onSeeking = () => { seekedTo = media.currentTime; };
    media.addEventListener("seeking", onSeeking);
    const position = media.currentTime;
    media.api.trigger(Hls.Events.ERROR, {
      type: Hls.ErrorTypes.MEDIA_ERROR, details: Hls.ErrorDetails.BUFFER_STALLED_ERROR, fatal: false,
      error: new Error("stalled"), buffer: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    media.removeEventListener("seeking", onSeeking);
    return { position, seekedTo };
  });
  const playing = await reportStall();
  expect(playing.seekedTo).not.toBeNull();
  expect(Math.abs(playing.seekedTo! - playing.position)).toBeLessThan(0.1);

  await player.evaluate((element: ChunkifyPlayer) => element.media.pause());
  expect((await reportStall()).seekedTo).toBeNull();
  expect(await page.evaluate(() => (window as typeof window & { playbackErrors: string[] }).playbackErrors)).toEqual([]);
});

test("re-issues an hls.js seek that never completes", async ({ page }) => {
  const hlsJsSupported = await page.evaluate(async () => (await import("hls-video-element")).Hls.isSupported());
  test.skip(!hlsJsSupported, "This browser uses native HLS playback");

  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player src="/tests/fixtures/media/master.m3u8" muted></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => (
    element.media.readyState >= 3 && !element.media.seeking && element.media.currentTime > 0.5
  ))).toBe(true);
  await player.evaluate((element: ChunkifyPlayer) => element.media.pause());

  // Linux WebKit can leave an early seek pending forever while its target is buffered.
  const seekAgainAfter = (completes: boolean) => player.evaluate(async (element: ChunkifyPlayer, completes) => {
    const media = element.media;
    const prototype = Object.getPrototypeOf(media) as object;
    const currentTime = Object.getOwnPropertyDescriptor(prototype, "currentTime")
      ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(prototype), "currentTime")!;
    const sets: number[] = [];
    let seeking = true;
    Object.defineProperty(media, "seeking", { configurable: true, get: () => seeking });
    Object.defineProperty(media, "currentTime", {
      configurable: true,
      get: () => currentTime.get!.call(media),
      set: (value: number) => { sets.push(value); },
    });
    const position = media.currentTime;
    media.dispatchEvent(new Event("seeking"));
    if (completes) {
      seeking = false;
      media.dispatchEvent(new Event("seeked"));
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    delete (media as unknown as Record<string, unknown>).seeking;
    delete (media as unknown as Record<string, unknown>).currentTime;
    media.dispatchEvent(new Event("seeked"));
    return { position, sets };
  }, completes);

  expect((await seekAgainAfter(true)).sets).toEqual([]);
  const stuck = await seekAgainAfter(false);
  expect(stuck.sets[0]).toBe(stuck.position);
  expect(stuck.sets.length).toBeLessThanOrEqual(3);
});

test("native live HLS keeps a seek made before the first Play", async ({ page, browserName }) => {
  test.skip(browserName !== "webkit", "Native HLS is only available in WebKit");
  const supportsNativeHls = await page.evaluate(() => Boolean(
    document.createElement("video").canPlayType("application/vnd.apple.mpegurl"),
  ));
  test.skip(!supportsNativeHls, "This WebKit build does not support native HLS");
  await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    Hls.isSupported = () => false;
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/live.m3u8" controls muted></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
    .toBeGreaterThanOrEqual(2);
  await player.evaluate((element: ChunkifyPlayer) => { element.media.currentTime = 3; });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
    .toBeGreaterThan(2.5);
  await player.locator("media-control-bar media-play-button").first()
    .evaluate((button: HTMLElement) => button.click());
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
    .toBeGreaterThan(3.25);
  expect(await player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
    .toBeLessThan(5);
});

// Media Chrome reads seekable before an MP4 with preload="none" has loaded. WebKit on Linux, but not
// Safari, then keeps reporting a duration of 0, so the timeline and playback do not work at all.
const skipUnloadedMp4OnLinuxWebKit = (browserName: string) => {
  test.skip(browserName === "webkit" && process.platform === "linux", "Linux WebKit loses the MP4 duration");
};

for (const [source, duration, autoSeekToLive, first] of [
  ["background/stream.m3u8", 30, false, 0.2], ["background/stream.m3u8", 30, false, 0.65],
  ["background/video.mp4", 30, false, 0.2], ["event.m3u8", null, false, 0.2], ["event.m3u8", null, true, 0.2],
] as const) test(`shows and plays the frame chosen on the timeline before Play with preload=none: ${source} after ${first}${autoSeekToLive ? " with live opt-in" : ""}`, async ({ page, browserName }) => {
  if (source.endsWith(".mp4")) skipUnloadedMp4OnLinuxWebKit(browserName);
  const mediaRequests: string[] = [];
  page.on("request", (request) => {
    if (/\.(m4s|mp4)$/.test(new URL(request.url()).pathname)) mediaRequests.push(request.url());
  });
  await page.evaluate(([source, autoSeekToLive]) => {
    document.body.innerHTML = `<chunkify-player src="/tests/fixtures/media/${source}" preload="none"
      controls muted ${autoSeekToLive ? "autoseektolive" : ""} style="width: 640px; height: 360px"></chunkify-player>`;
  }, [source, autoSeekToLive] as const);
  const player = page.locator("chunkify-player");
  const state = () => player.evaluate((element: ChunkifyPlayer) => ({
    currentTime: element.media.currentTime, readyState: element.media.readyState,
    paused: element.media.paused, seeking: element.media.seeking,
  }));
  if (source.endsWith(".m3u8")) {
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.seekable.length
      || Number(element.media.duration > 0))).toBeGreaterThan(0);
  }
  await page.waitForTimeout(500);
  expect(mediaRequests).toEqual([]);
  expect((await state()).readyState).toBe(0);

  const timeline = player.locator("media-time-range");
  const box = (await timeline.boundingBox())!;
  const end = duration ?? await player.evaluate((element: ChunkifyPlayer) => {
    const { seekable } = element.media;
    return seekable.end(seekable.length - 1);
  });
  // A second choice made while the first one loads replaces it, also when it is earlier.
  await page.mouse.click(box.x + box.width * first, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect.poll(async () => {
    const { readyState, seeking, currentTime } = await state();
    return readyState >= 2 && !seeking && Math.abs(currentTime - end * 0.6) < 1;
  }).toBe(true);
  // The position must hold once hls.js and the browser have finished their own start seeks.
  await page.waitForTimeout(300);
  const sought = await state();
  expect(sought.paused).toBe(true);
  expect(Math.abs(sought.currentTime - end * 0.6)).toBeLessThan(1);

  await player.locator("media-control-bar media-play-button").first()
    .evaluate((button: HTMLElement) => button.click());
  await expect.poll(async () => (await state()).currentTime).toBeGreaterThan(sought.currentTime + 0.5);
  const played = await player.evaluate((element: ChunkifyPlayer) => element.media.played.start(0));
  expect(Math.abs(played - sought.currentTime)).toBeLessThan(0.5);
});

for (const [playlist, preload, expected] of [
  ["background/stream.m3u8", "none", 18], ["background/stream.m3u8", "metadata", 18], ["event.m3u8", "none", 21.6],
] as const) test(`keeps a timeline choice made before the HLS playlist has loaded: ${playlist} with preload=${preload}`, async ({ page }) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/${playlist}`, async (route) => { await released; await route.continue(); });
  await page.evaluate(([playlist, preload]) => {
    document.body.innerHTML = `<chunkify-player src="/tests/fixtures/media/${playlist}"
      preload="${preload}" controls muted style="width: 640px; height: 360px"></chunkify-player>`;
  }, [playlist, preload] as const);
  const player = page.locator("chunkify-player");
  const box = (await player.locator("media-time-range").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
  release();
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    element.media.readyState >= 2 && !element.media.seeking && element.media.currentTime)).toBeCloseTo(expected, 0);
});

for (const [preload, playFirst] of [
  ["auto", false], ["metadata", false], ["metadata", true], ["none", false], ["none", true],
] as const) test(`buffers normally once playing with preload=${preload}${playFirst ? " when Play comes before the playlist" : ""}`, async ({ page }) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/background/stream.m3u8", async (route) => { await released; await route.continue(); });
  await page.evaluate((preload) => {
    document.body.innerHTML = `<chunkify-player src="/tests/fixtures/media/background/stream.m3u8"
      preload="${preload}" controls muted style="width: 640px; height: 360px"></chunkify-player>`;
  }, preload);
  const player = page.locator("chunkify-player");
  const limit = () => player.evaluate((element: ChunkifyPlayer) =>
    (element.media as ChunkifyPlayer["media"] & { api?: { config: { maxBufferLength: number } } }).api?.config.maxBufferLength);
  await expect.poll(limit).toBeGreaterThan(0);
  const play = () => player.evaluate((element: ChunkifyPlayer) => { void element.media.play().catch(() => {}); });
  if (playFirst) await play();
  release();
  if (!playFirst) {
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.seekable.length)).toBe(1);
    if (preload === "none") {
      const box = (await player.locator("media-time-range").boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.1, box.y + box.height / 2);
      await expect.poll(limit).toBe(1);
    }
    await play();
  }
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
    const { buffered, currentTime } = element.media;
    return currentTime > 0 && buffered.length ? buffered.end(buffered.length - 1) : 0;
  })).toBeGreaterThan(29);
  expect(await limit()).toBe(30);
});

test("a new source does not keep the loading or position of an early seek", async ({ page, browserName }) => {
  skipUnloadedMp4OnLinuxWebKit(browserName);
  const requests: string[] = [];
  page.on("request", (request) => { requests.push(new URL(request.url()).pathname); });
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player src="/tests/fixtures/media/background/video.mp4"
      preload="none" controls muted style="width: 640px; height: 360px"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const box = (await player.locator("media-time-range").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime)).toBeGreaterThan(17);
  await player.evaluate((element: ChunkifyPlayer) => { element.src = "/tests/fixtures/media/video.mp4"; });
  await page.waitForTimeout(500);
  // WebKit loads a replacement source despite preload="none", also in a plain video element.
  if (browserName !== "webkit") expect(requests).not.toContain("/tests/fixtures/media/video.mp4");
  expect(await player.evaluate((element: ChunkifyPlayer) => [element.media.preload, element.media.currentTime]))
    .toEqual(["none", 0]);
});

for (const autoSeekToLive of [false, true]) test(`custom themes ${autoSeekToLive ? "seek to live with opt-in" : "keep the default live start"} when Play is pressed`, async ({ page }) => {
  await page.evaluate(async (autoSeekToLive) => {
    const { registerPlayerTheme } = await import("@chunkify/player");
    const template = document.createElement("template");
    template.innerHTML = `<media-controller>
      <slot name="media" slot="media"></slot>
      <media-play-button></media-play-button>
    </media-controller>`;
    registerPlayerTheme("minimal", template);
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/live.m3u8" theme="minimal" controls muted
      ${autoSeekToLive ? "autoseektolive" : ""}></chunkify-player>`;
  }, autoSeekToLive);
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
    .toBeGreaterThanOrEqual(2);
  if (autoSeekToLive) {
    await player.evaluate((element: ChunkifyPlayer) => {
      element.media.currentTime = element.media.seekable.start(0);
    });
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
      .toBeLessThan(2);
  }
  const clickTime = await player.evaluate((element: ChunkifyPlayer) => {
    const button = element.shadowRoot?.querySelector("media-theme")
      ?.shadowRoot?.querySelector<HTMLElement>("media-play-button");
    if (!button) throw new Error("Custom theme has no play button");
    button.click();
    return element.media.currentTime;
  });
  if (autoSeekToLive) {
    expect(clickTime).toBeGreaterThan(2);
    return;
  }
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime))
    .toBeGreaterThan(0.25);
  const position = await player.evaluate((element: ChunkifyPlayer) => ({
    currentTime: element.media.currentTime,
    seekableStart: element.media.seekable.start(0),
    readyState: element.media.readyState,
  }));
  expect(position.readyState).toBeGreaterThanOrEqual(2);
  expect(position.currentTime - position.seekableStart).toBeLessThan(2);
});

test("keeps the theme and controls inside a fixed player box", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player controls
      style="display:block;width:400px;height:225px"></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => {
    const playerBounds = element.getBoundingClientRect();
    const theme = element.shadowRoot?.querySelector("[part=theme]");
    const controlBar = theme?.shadowRoot?.querySelector("media-control-bar");
    const themeBounds = theme?.getBoundingClientRect();
    const controlBounds = controlBar?.getBoundingClientRect();
    const iconCenterOffsets = Array.from(theme?.shadowRoot?.querySelectorAll<HTMLElement>(".control-button") ?? [])
      .filter((button) => button.getBoundingClientRect().width > 0)
      .map((button) => {
        const buttonBounds = button.getBoundingClientRect();
        const icon = Array.from(button.children)
          .find((child) => child.getBoundingClientRect().width > 0)
          ?? button.shadowRoot?.querySelector('slot[name="icon"]');
        const iconBounds = icon?.getBoundingClientRect();
        return iconBounds
          ? Math.round(((iconBounds.left + iconBounds.width / 2)
            - (buttonBounds.left + buttonBounds.width / 2)) * 100) / 100
          : null;
      });
    return {
      themeHeight: themeBounds?.height,
      playerHeight: playerBounds.height,
      controlsInside: Boolean(controlBounds
        && controlBounds.top >= playerBounds.top
        && controlBounds.bottom <= playerBounds.bottom),
      // Text labels can be centered on fractional pixels across browser engines.
      iconsCentered: iconCenterOffsets.length > 0
        && iconCenterOffsets.every((offset) => offset !== null && Math.abs(offset) < 0.1),
    };
  })).toEqual({
    themeHeight: 225,
    playerHeight: 225,
    controlsInside: true,
    iconsCentered: true,
  });
});

for (const source of ["/tests/fixtures/media/master.m3u8", "/tests/fixtures/media/video.mp4"]) {
  test(`clearing ${source.endsWith("m3u8") ? "HLS" : "MP4"} stops playback and leaves an idle video`, async ({ page }) => {
    await page.evaluate((source) => {
      document.body.innerHTML = `<chunkify-player src="${source}" muted></chunkify-player>`;
    }, source);
    const player = page.locator("chunkify-player");
    const minimumReadyState = source.endsWith(".m3u8") ? 2 : 1;
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(minimumReadyState);
    await player.evaluate((element: ChunkifyPlayer) => { element.src = null; });
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBe(0);
    expect(await player.evaluate((element: ChunkifyPlayer) => ({
      tag: element.media.localName,
      src: element.media.getAttribute("src"),
      paused: element.media.paused,
    }))).toEqual({ tag: "video", src: null, paused: true });
  });
}

test("option changes preserve native playback state", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = '<chunkify-player src="/tests/fixtures/media/video.mp4" muted></chunkify-player>';
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(1);
  await player.evaluate(async (element: ChunkifyPlayer) => {
    await element.media.play();
    element.media.muted = false;
    element.media.addEventListener("loadstart", () => { element.dataset.reloaded = "true"; });
    element.controls = true;
    element.poster = "/tests/fixtures/media/poster.jpg";
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime)).toBeGreaterThan(0.1);
  expect(await player.evaluate((element: ChunkifyPlayer) => ({
    muted: element.media.muted,
    paused: element.media.paused,
    reloaded: element.dataset.reloaded ?? null,
  }))).toEqual({ muted: false, paused: false, reloaded: null });
});

test("removing a newly connected HLS player cannot start a late engine", async ({ page }) => {
  expect(await page.evaluate(async () => {
    const player = document.createElement("chunkify-player");
    player.src = "/tests/fixtures/media/master.m3u8";
    document.body.append(player);
    const media = player.media as HTMLVideoElement & { api?: unknown };
    player.remove();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { source: media.getAttribute("src"), hasEngine: Boolean(media.api) };
  })).toEqual({ source: null, hasEngine: false });
});

test("mirrors standard tracks into HLS and MP4 media", async ({ page }) => {
  await page.route("**/captions.vtt", (route) => route.fulfill({
    contentType: "text/vtt",
    body: "WEBVTT\n\n00:00.000 --> 00:06.000\nHello from Chunkify\n",
  }));
  await page.route("**/captions-fr.vtt", (route) => route.fulfill({
    contentType: "text/vtt",
    body: "WEBVTT\n\n00:00.000 --> 00:06.000\nBonjour de Chunkify\n",
  }));
  await page.route("**/thumbnails.vtt", (route) => route.fulfill({
    contentType: "text/vtt",
    body: "WEBVTT\n\n00:00.000 --> 00:06.000\n/tests/fixtures/media/poster.jpg#xywh=0,0,256,144\n",
  }));
  await page.evaluate(() => {
    document.body.innerHTML = `
      <chunkify-player src="/tests/fixtures/media/master.m3u8" controls muted>
        <track default kind="captions" srclang="en" label="English" src="/captions.vtt">
        <track kind="captions" srclang="fr" label="Français" src="/captions-fr.vtt">
        <track default kind="metadata" label="thumbnails" src="/thumbnails.vtt">
      </chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    Array.from(element.media.querySelectorAll<HTMLTrackElement>(":scope > track"), (track) => ({
      kind: track.kind,
      label: track.label,
      source: track.getAttribute("src"),
    })),
  )).toEqual([
    { kind: "captions", label: "English", source: "/captions.vtt" },
    { kind: "captions", label: "Français", source: "/captions-fr.vtt" },
    { kind: "metadata", label: "thumbnails", source: "/thumbnails.vtt" },
  ]);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    Array.from(element.media.textTracks, (track) => track.label),
  )).toEqual(expect.arrayContaining(["English", "Français", "thumbnails"]));

  await player.evaluate((element: ChunkifyPlayer) => {
    element.querySelector("track[srclang=fr]")?.setAttribute("label", "French");
    element.querySelector("track[srclang=fr]")?.setAttribute("default", "");
    element.querySelector("track[kind=metadata]")?.setAttribute("src", "/thumbnails.vtt?updated");
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => ({
    french: element.media.querySelector("track[srclang=fr]")?.getAttribute("label"),
    frenchDefault: element.media.querySelector("track[srclang=fr]")?.hasAttribute("default"),
    thumbnailSource: element.media.querySelector("track[kind=metadata]")?.getAttribute("src"),
  }))).toEqual({
    french: "French",
    frenchDefault: true,
    thumbnailSource: "/thumbnails.vtt?updated",
  });

  await player.evaluate((element: ChunkifyPlayer) => {
    element.src = "/tests/fixtures/media/video.mp4";
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => ({
    media: element.media.localName,
    tracks: element.media.querySelectorAll(":scope > track").length,
  }))).toEqual({ media: "video", tracks: 3 });

  await player.evaluate((element: ChunkifyPlayer) => {
    const captions = element.querySelector("track[kind=captions]");
    captions?.setAttribute("label", "English captions");
    element.querySelector("track[kind=metadata]")?.remove();
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    Array.from(element.media.querySelectorAll<HTMLTrackElement>(":scope > track"), (track) => track.label),
  )).toEqual(["English captions", "French"]);
});

for (const source of ["master.m3u8", "video.mp4"] as const) {
  test(`chooses and disables caption tracks in ${source}`, async ({ page }) => {
    await page.route("**/captions-en.vtt", (route) => route.fulfill({
      contentType: "text/vtt", body: "WEBVTT\n\n00:00.000 --> 00:06.000\nEnglish captions\n",
    }));
    await page.route("**/captions-fr.vtt", (route) => route.fulfill({
      contentType: "text/vtt", body: "WEBVTT\n\n00:00.000 --> 00:06.000\nSous-titres français\n",
    }));
    await page.evaluate((src) => {
      const width = src === "video.mp4" ? 320 : 640;
      const height = src === "video.mp4" ? 180 : 360;
      document.body.innerHTML = `<chunkify-player controls muted
        style="width:${width}px;height:${height}px" src="/tests/fixtures/media/${src}">
        <track kind="captions" srclang="en" label="English" src="/captions-en.vtt">
        <track kind="captions" srclang="fr" label="Français" src="/captions-fr.vtt">
      </chunkify-player>`;
    }, source);
    const player = page.locator("chunkify-player");
    const button = player.locator("media-captions-menu-button");
    const menu = player.locator("#captions-menu");
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState))
      .toBeGreaterThanOrEqual(source === "video.mp4" ? 1 : 2);
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
      Array.from(element.media.textTracks, (track) => track.label))).toEqual(["English", "Français"]);
    await expect(button).toBeVisible();
    await button.click();
    await expect(menu).toBeVisible();
    await expect(menu.locator("media-chrome-menu-item")).toHaveCount(3);
    await menu.locator("media-chrome-menu-item").filter({ hasText: "Français" }).click();
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
      Array.from(element.media.textTracks, (track) => [track.label, track.mode]))).toEqual([
      ["English", "disabled"], ["Français", "showing"],
    ]);

    await button.click();
    await menu.locator("media-chrome-menu-item").filter({ hasText: "Off" }).click();
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
      Array.from(element.media.textTracks, (track) => track.mode))).toEqual(["disabled", "disabled"]);
  });
}

test("keeps the basic example toolbar near the bottom with caption tracks", async ({ page }) => {
  await page.goto("/examples/basic/");
  const player = page.locator("chunkify-player");
  await expect(player.locator("media-control-bar")).toBeVisible();
  const bottomGap = () => player.evaluate((element) => {
    const controller = element.shadowRoot?.querySelector("[part=theme]")?.shadowRoot?.querySelector("media-controller");
    const bar = controller?.querySelector("media-control-bar");
    if (!controller || !bar) throw new Error("Player toolbar is missing");
    return (controller.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom)
      / controller.getBoundingClientRect().height;
  });
  expect(await bottomGap()).toBeLessThan(0.2);
  await player.locator("media-captions-menu-button").click();
  await expect(player.locator("#captions-menu")).toBeVisible();
  expect(await bottomGap()).toBeLessThan(0.2);
});

test("creates thumbnail previews from the thumbnails attribute", async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = `<chunkify-player
      src="/tests/fixtures/media/master.m3u8"
      thumbnails="/tests/fixtures/media/thumbnails.vtt"
      controls muted
    ></chunkify-player>`;
  });
  const player = page.locator("chunkify-player");
  const thumbnailTracks = () => player.evaluate((element: ChunkifyPlayer) => ({
    property: element.thumbnails,
    tracks: Array.from(element.media.querySelectorAll<HTMLTrackElement>(":scope > track"), (track) => ({
      default: track.default,
      kind: track.kind,
      label: track.label,
      source: track.getAttribute("src"),
    })),
  }));

  await expect.poll(thumbnailTracks).toEqual({
    property: "/tests/fixtures/media/thumbnails.vtt",
    tracks: [{
      default: true,
      kind: "metadata",
      label: "thumbnails",
      source: "/tests/fixtures/media/thumbnails.vtt",
    }],
  });

  await player.evaluate((element: ChunkifyPlayer) => {
    element.thumbnails = "/thumbnails-updated.vtt";
    const track = document.createElement("track");
    track.kind = "metadata";
    track.label = "thumbnails";
    track.src = "/thumbnails-explicit.vtt";
    element.append(track);
  });
  await expect.poll(thumbnailTracks).toEqual({
    property: "/thumbnails-updated.vtt",
    tracks: [{
      default: false,
      kind: "metadata",
      label: "thumbnails",
      source: "/thumbnails-explicit.vtt",
    }],
  });

  await player.evaluate((element: ChunkifyPlayer) => {
    element.querySelector("track")?.remove();
  });
  await expect.poll(thumbnailTracks).toEqual({
    property: "/thumbnails-updated.vtt",
    tracks: [{
      default: true,
      kind: "metadata",
      label: "thumbnails",
      source: "/thumbnails-updated.vtt",
    }],
  });

  await player.evaluate((element: ChunkifyPlayer) => { element.thumbnails = null; });
  await expect.poll(thumbnailTracks).toEqual({ property: "", tracks: [] });
});
