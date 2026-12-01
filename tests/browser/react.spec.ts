import { expect, test } from "@playwright/test";
import type { ChunkifyPlayer } from "../../packages/player/src/index.js";

test.beforeEach(async ({ page }) => {
  await page.goto("/tests/fixtures/react.html");
  await expect.poll(() => page.evaluate(() => Boolean(window.reactFixture))).toBe(true);
});

test("React props configure playback and expose the player through a ref", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/master.m3u8",
    poster: "/tests/fixtures/media/poster.jpg",
    thumbnails: "/tests/fixtures/media/thumbnails.vtt",
    preload: "auto",
    crossOrigin: "anonymous",
    controls: true,
    muted: true,
    playsInline: true,
    autoSeekToLive: true,
    theme: "default",
    aspectRatio: "portrait",
    className: "customer-player",
  }));

  const player = page.locator("chunkify-player");
  await expect(player).toHaveClass("customer-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => {
    const element = window.reactFixture.ref.current;
    return {
      sameElement: element === document.querySelector("chunkify-player"),
      mediaTag: element?.media.localName,
      poster: element?.poster,
      thumbnails: element?.thumbnails,
      crossOrigin: element?.crossOrigin,
      controls: element?.controls,
      autoSeekToLive: element?.autoSeekToLive,
      theme: element?.theme,
      aspectRatio: element?.aspectRatio,
      computedAspectRatio: element ? getComputedStyle(element).aspectRatio : null,
      tracks: element?.media.querySelectorAll(":scope > track").length,
    };
  })).toEqual({
    sameElement: true,
    mediaTag: "hls-video",
    poster: "/tests/fixtures/media/poster.jpg",
    thumbnails: "/tests/fixtures/media/thumbnails.vtt",
    crossOrigin: "anonymous",
    controls: true,
    autoSeekToLive: true,
    theme: "default",
    aspectRatio: "portrait",
    computedAspectRatio: "9 / 16",
    tracks: 1,
  });
});

test("React updates callbacks and switches between HLS and MP4", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/master.m3u8",
    muted: true,
    onPlay() { document.body.dataset.firstPlays = "1"; },
  }));
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => window.reactFixture.ref.current!.media.play());
  await expect(page.locator("body")).toHaveAttribute("data-first-plays", "1");

  await page.evaluate(() => {
    window.reactFixture.ref.current!.media.pause();
    window.reactFixture.render({
      src: "/tests/fixtures/media/video.mp4",
      muted: true,
      onPlay(event) {
        document.body.dataset.nextPlays = "1";
        document.body.dataset.eventTarget = String(event.currentTarget === window.reactFixture.ref.current);
      },
    });
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.localName)).toBe("video");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(1);
  await page.evaluate(() => window.reactFixture.ref.current!.media.play());
  await expect(page.locator("body")).toHaveAttribute("data-next-plays", "1");
  await expect(page.locator("body")).toHaveAttribute("data-event-target", "true");
});

test("React forwards and removes an explicit source type", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    type: "application/vnd.apple.mpegurl",
  }));
  const player = page.locator("chunkify-player");
  await expect(player).toHaveAttribute("type", "application/vnd.apple.mpegurl");
  expect(await player.evaluate((element: ChunkifyPlayer) => element.type)).toBe("application/vnd.apple.mpegurl");

  await page.evaluate(() => window.reactFixture.render({}));
  await expect(player).not.toHaveAttribute("type");
});

test("React unmount clears the ref and stops playback", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/master.m3u8",
    muted: true,
  }));
  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  const oldPlayer = await player.elementHandle();
  await page.evaluate(() => window.reactFixture.render(null));
  expect(await page.evaluate(() => window.reactFixture.ref.current)).toBeNull();
  expect(await oldPlayer!.evaluate((element: ChunkifyPlayer) => ({
    connected: element.isConnected,
    source: element.media.getAttribute("src"),
    paused: element.media.paused,
  }))).toEqual({ connected: false, source: null, paused: true });
});

test("React callback refs clean up in Strict Mode", async ({ page }) => {
  await page.evaluate(() => {
    let setups = 0;
    let cleanups = 0;
    window.reactFixture.render({
      ref(element) {
        if (!element) return;
        document.body.dataset.refSetups = String(++setups);
        return () => { document.body.dataset.refCleanups = String(++cleanups); };
      },
    });
  });
  await expect(page.locator("body")).toHaveAttribute("data-ref-setups", "2");
  await expect(page.locator("body")).toHaveAttribute("data-ref-cleanups", "1");
  await page.evaluate(() => window.reactFixture.render(null));
  await expect(page.locator("body")).toHaveAttribute("data-ref-cleanups", "2");
});

test("React forwards private-playback options and errors", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    credentials: "include",
    onPlaybackError(event) {
      document.body.dataset.playbackError = JSON.stringify(event.detail);
    },
  }));
  const player = page.locator("chunkify-player");
  await expect(player).toHaveAttribute("credentials", "include");
  await player.evaluate((element: ChunkifyPlayer) => {
    element.dispatchEvent(new CustomEvent("playback-error", {
      detail: {
        code: "network-error",
        message: "The video could not load. Check the source URL and access permissions.",
        engine: "hlsjs",
      },
    }));
  });
  await expect(page.locator("body")).toHaveAttribute(
    "data-playback-error",
    /"code":"network-error".*"engine":"hlsjs"/,
  );
});

test("React can disable and restore the HLS rendition size cap", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/master.m3u8",
    capRenditionToPlayerSize: false,
  }));
  const player = page.locator("chunkify-player");
  await expect(player).toHaveAttribute("cap-rendition-to-player-size", "false");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.capRenditionToPlayerSize))
    .toBe(false);

  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/master.m3u8",
  }));
  await expect(player).not.toHaveAttribute("cap-rendition-to-player-size");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.capRenditionToPlayerSize))
    .toBe(true);
});

test("React forwards and removes player colors", async ({ page }) => {
  await page.evaluate(() => window.reactFixture.render({
    primaryColor: "#700cd4",
    secondaryColor: "#bb1111",
    accentColor: "#cf2626",
  }));
  const player = page.locator("chunkify-player");
  await expect(player).toHaveAttribute("primary-color", "#700cd4");
  await expect(player).toHaveAttribute("secondary-color", "#bb1111");
  await expect(player).toHaveAttribute("accent-color", "#cf2626");
  expect(await player.evaluate((element: ChunkifyPlayer) => {
    const theme = element.shadowRoot?.querySelector<HTMLElement>("[part=theme]");
    return {
      primary: theme?.style.getPropertyValue("--media-primary-color"),
      secondary: theme?.style.getPropertyValue("--media-secondary-color"),
      accent: theme?.style.getPropertyValue("--media-accent-color"),
    };
  })).toEqual({ primary: "#700cd4", secondary: "#bb1111", accent: "#cf2626" });

  await page.evaluate(() => window.reactFixture.render({}));
  await expect(player).not.toHaveAttribute("primary-color");
  await expect(player).not.toHaveAttribute("secondary-color");
  await expect(player).not.toHaveAttribute("accent-color");
});

test("React analytics props start built-in tracking", async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await page.route("**/react-events", async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, body: "{}" });
  });
  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/video.mp4",
    muted: true,
    analytics: true,
    analyticsEndpoint: "/react-events",
    analyticsIngestKey: "public-key",
    analyticsVideoId: "react_video",
    analyticsCustom: { plan: "premium", seats: 5 },
  }));
  const player = page.locator("chunkify-player");
  await expect(player).toHaveAttribute("analytics-custom-seats", "5");
  await expect(player).toHaveAttribute("analytics-video-id", "react_video");
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  await expect.poll(() => bodies.map((body) => [body.event_name, body.video_id, body.custom])[0])
    .toEqual(["chunkify.video.view_started", "react_video", { plan: "premium", seats: "5" }]);

  await page.evaluate(() => window.reactFixture.render({
    src: "/tests/fixtures/media/video.mp4",
    muted: true,
    analyticsEndpoint: "/react-events",
    analyticsIngestKey: "public-key",
    analyticsVideoId: "react_video",
  }));
  await expect(player).not.toHaveAttribute("analytics");
  await expect(player).not.toHaveAttribute("analytics-custom-plan");
  // The final events are sent together and can arrive in either order.
  await expect.poll(() => bodies.some((body) => body.event_name === "chunkify.video.view_ended")).toBe(true);
});

test("React props configure and clear the watermark", async ({ page }) => {
  const logo = "data:image/svg+xml," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="white"/></svg>`);
  const render = (props: Record<string, unknown>) => page.evaluate((props) => window.reactFixture.render({
    src: "/tests/fixtures/media/video.mp4",
    controls: true,
    muted: true,
    ...props,
  }), props);
  const state = () => page.locator("chunkify-player").evaluate((element: ChunkifyPlayer) => {
    const image = element.shadowRoot!.querySelector<HTMLImageElement>("[part=watermark]")!;
    return {
      src: image.getAttribute("src"),
      position: element.watermarkPosition,
      offset: element.watermarkOffset,
      size: element.watermarkSize,
      opacity: element.watermarkOpacity,
      shown: !element.shadowRoot!.querySelector<HTMLElement>(".watermark-layer")!.hidden,
    };
  });

  await render({ watermarkSrc: logo, watermarkPosition: "bottom-left", watermarkOffset: 6,
    watermarkSize: 140, watermarkOpacity: 0.7, watermarkAutohide: true });
  await expect.poll(state).toEqual({ src: logo, position: "bottom-left", offset: 6, size: 140, opacity: 0.7,
    shown: true });
  await expect(page.locator("chunkify-player")).toHaveAttribute("watermark-autohide", "");

  await render({ watermarkSrc: logo, watermarkPosition: "top-left", watermarkOffset: 40,
    watermarkSize: 500, watermarkOpacity: 2 });
  await expect.poll(state).toEqual({ src: logo, position: "top-left", offset: 20, size: 300, opacity: 1,
    shown: true });

  await render({});
  await expect.poll(state).toEqual({ src: null, position: "top-right", offset: 3, size: 100, opacity: 1,
    shown: false });
  await expect(page.locator("chunkify-player")).not.toHaveAttribute("watermark-size");
  await expect(page.locator("chunkify-player")).not.toHaveAttribute("watermark-opacity");
  await expect(page.locator("chunkify-player")).not.toHaveAttribute("watermark-autohide");
});

test("React props configure the control-bar logo", async ({ page }) => {
  const logo = "data:image/svg+xml," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 20"><rect width="80" height="20" fill="white"/></svg>`);
  const render = (props: Record<string, unknown>) => page.evaluate((props) => window.reactFixture.render({
    src: "/tests/fixtures/media/video.mp4",
    controls: true,
    muted: true,
    style: { width: "640px", aspectRatio: "16 / 9" },
    ...props,
  }), props);
  const state = () => page.locator("chunkify-player").evaluate((element: ChunkifyPlayer) => {
    const brand = element.shadowRoot!.querySelector<HTMLAnchorElement>("[part=brand]")!;
    return {
      src: brand.querySelector("img")!.getAttribute("src"),
      href: brand.getAttribute("href"),
      label: brand.getAttribute("aria-label"),
      shown: !brand.hidden,
    };
  });

  await render({ brandSrc: logo, brandHref: "https://example.com/", brandLabel: "Example" });
  await expect.poll(state).toEqual({
    src: logo, href: "https://example.com/", label: "Example (opens in a new tab)", shown: true,
  });

  await render({});
  await expect.poll(state).toEqual({ src: null, href: null, label: null, shown: false });
});
