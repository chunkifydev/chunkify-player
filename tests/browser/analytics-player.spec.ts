import { expect, test } from "@playwright/test";
import type { ChunkifyPlayer } from "../../packages/player/src/index.js";
import type { ChunkifyPlayerAnalyticsEvent } from "../../packages/analytics/src/index.js";

test("monitor selects the video collector or Chunkify adapter from its target", async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.waitForFunction(() => Boolean(customElements.get("chunkify-player")));

  const result = await page.evaluate(async () => {
    const { monitor } = await import("@chunkify/player-analytics");
    const videoEvents: ChunkifyPlayerAnalyticsEvent[] = [];
    const playerEvents: ChunkifyPlayerAnalyticsEvent[] = [];
    const video = document.createElement("video");
    const player: ChunkifyPlayer = document.createElement("chunkify-player");
    video.style.cssText = "width:160px;height:90px";
    player.style.cssText = "width:320px;height:180px";
    player.preload = "none";
    document.body.append(video, player);

    const videoSession = monitor(video, {
      videoId: "asset-video", includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { videoEvents.push(event); } }],
    });
    const playerSession = monitor(player, {
      videoId: "asset-player", includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { playerEvents.push(event); } }],
    });
    video.dispatchEvent(new Event("play"));
    player.media.dispatchEvent(new Event("play"));
    player.src = "/video.m3u8";
    player.media.dispatchEvent(new Event("play"));
    videoSession.destroy();
    playerSession.destroy();
    player.remove();
    video.remove();

    return {
      video: videoEvents.map((event) => [event.event_name, event.reason, event.video_id]),
      player: playerEvents.map((event) => [event.event_name, event.reason, event.video_id]),
      videoSizes: videoEvents.map((event) => [event.player_width_px, event.player_height_px]),
      playerSizes: playerEvents.map((event) => [event.player_width_px, event.player_height_px]),
    };
  });

  expect(result.video).toEqual([
    ["chunkify.video.view_started", null, "asset-video"],
    ["chunkify.video.view_ended", "destroyed", "asset-video"],
  ]);
  expect(result.player).toEqual([
    ["chunkify.video.view_started", null, "asset-player"],
    ["chunkify.video.view_ended", "source_changed", "asset-player"],
    ["chunkify.video.view_started", null, "asset-player"],
    ["chunkify.video.view_ended", "destroyed", "asset-player"],
  ]);
  expect(result.videoSizes).toEqual([[160, 90], [160, 90]]);
  expect(result.playerSizes).toEqual(Array(4).fill([320, 180]));
});

test("Chunkify Player sends the delivery format it chose, even when the URL has no extension", async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.waitForFunction(() => Boolean(customElements.get("chunkify-player")));

  const result = await page.evaluate(async () => {
    const { monitor } = await import("@chunkify/player-analytics");
    const events: ChunkifyPlayerAnalyticsEvent[] = [];
    const player: ChunkifyPlayer = document.createElement("chunkify-player");
    player.preload = "none";
    player.src = "/media/stream";
    document.body.append(player);
    const session = monitor(player, {
      videoId: "asset-format", includeEvents: ["view_started"],
      destinations: [{ send(event) { events.push(event); } }],
    });
    const elements = [player.media.localName];
    player.media.dispatchEvent(new Event("play"));
    // The type attribute makes the player play the same URL as HLS, in a new media element.
    player.setAttribute("type", "application/x-mpegURL");
    elements.push(player.media.localName);
    player.media.dispatchEvent(new Event("play"));
    session.destroy();
    player.remove();
    return { elements, formats: events.map((event) => event.delivery_format) };
  });

  expect(result.elements).toEqual(["video", "hls-video"]);
  expect(result.formats).toEqual(["file", "hls"]);
});

test("the standalone adapter follows Chunkify Player media replacements", async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.waitForFunction(() => Boolean(customElements.get("chunkify-player")));

  const result = await page.evaluate(async () => {
    const { attachPlayerAnalytics } = await import("@chunkify/player-analytics/player");
    const events: ChunkifyPlayerAnalyticsEvent[] = [];
    const player: ChunkifyPlayer = document.createElement("chunkify-player");
    player.preload = "none";
    document.body.append(player);
    const custom = { plan: "premium", seats: 5 };
    const session = attachPlayerAnalytics(player, {
      videoId: "asset-adapter", custom,
      includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { events.push(event); } }],
    });

    const first = player.media;
    first.dispatchEvent(new Event("play"));
    custom.plan = ""; // Later media keeps the startup dimensions, even after an invalid change.
    player.src = "/video.m3u8";
    const second = player.media;
    second.dispatchEvent(new Event("play"));
    player.src = "/video.mp4";
    const third = player.media;
    third.dispatchEvent(new Event("play"));
    session.destroy();
    third.dispatchEvent(new Event("play"));
    player.remove();

    return {
      mediaKinds: [first.localName, second.localName, third.localName],
      events: events.map((event) => ({ name: event.event_name, reason: event.reason, video: event.video_id })),
      custom: events.filter((event) => event.event_name === "chunkify.video.view_started")
        .map((event) => "custom" in event ? event.custom : undefined),
    };
  });

  expect(result.mediaKinds).toEqual(["video", "hls-video", "video"]);
  expect(result.events).toEqual([
    { name: "chunkify.video.view_started", reason: null, video: "asset-adapter" },
    { name: "chunkify.video.view_ended", reason: "source_changed", video: "asset-adapter" },
    { name: "chunkify.video.view_started", reason: null, video: "asset-adapter" },
    { name: "chunkify.video.view_ended", reason: "source_changed", video: "asset-adapter" },
    { name: "chunkify.video.view_started", reason: null, video: "asset-adapter" },
    { name: "chunkify.video.view_ended", reason: "destroyed", video: "asset-adapter" },
  ]);
  expect(result.custom).toEqual(Array(3).fill({ plan: "premium", seats: 5 }));
});

test("real HLS playback keeps played ranges and playing time after a startup gap seek", async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.waitForFunction(() => Boolean(customElements.get("chunkify-player")));
  await page.evaluate(async () => {
    const { attachPlayerAnalytics } = await import("@chunkify/player-analytics/player");
    const state = window as typeof window & {
      analyticsEvents: ChunkifyPlayerAnalyticsEvent[];
      analyticsSession: ReturnType<typeof attachPlayerAnalytics>;
    };
    state.analyticsEvents = [];
    const player = document.createElement("chunkify-player");
    player.muted = true;
    player.src = "/tests/fixtures/media/master.m3u8";
    document.body.append(player);
    state.analyticsSession = attachPlayerAnalytics(player, {
      videoId: "asset-gap-seek", includeEvents: ["view_ended"],
      destinations: [{ send(event) { state.analyticsEvents.push(event); } }],
    });
  });

  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  // hls.js may jump a small gap at the start; WebKit then fires seeked without a later playing event.
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    element.media.seeking ? 0 : element.media.currentTime)).toBeGreaterThan(1);
  const ended = await page.evaluate(() => {
    const state = window as typeof window & {
      analyticsEvents: ChunkifyPlayerAnalyticsEvent[];
      analyticsSession: { destroy(): void };
    };
    state.analyticsSession.destroy();
    return state.analyticsEvents.at(-1)!;
  });
  expect(ended).toMatchObject({ event_name: "chunkify.video.view_ended", reason: "destroyed" });
  const playhead = ended.playhead_seconds!;
  expect(playhead).toBeGreaterThan(1);
  // WebKit can advance currentTime between reads within one task.
  expect(ended.maximum_playhead_seconds).toBeGreaterThan(playhead - 0.05);
  expect(ended.played_ranges!.at(-1)!.end_seconds).toBeGreaterThan(playhead - 0.05);
  const playedSeconds = ended.played_ranges!.reduce((total, range) => total + range.end_seconds - range.start_seconds, 0);
  expect(playedSeconds).toBeGreaterThan(playhead - 0.25);
  expect(ended.playing_time_ms).toBeGreaterThan((playhead - 0.25) * 1000);
});

for (const [format, from, to] of [
  ["MP4", "/tests/fixtures/media/video.mp4", "/tests/fixtures/media/video.mp4?next"],
  ["HLS", "/tests/fixtures/media/master.m3u8", "/tests/fixtures/media/master.m3u8?next"],
] as const) {
  test(`a ${format} to ${format} switch ends the view at the position reached`, async ({ page }) => {
    await page.goto("/tests/fixtures/player.html");
    await page.waitForFunction(() => Boolean(customElements.get("chunkify-player")));
    await page.evaluate(async (src) => {
      const { attachPlayerAnalytics } = await import("@chunkify/player-analytics/player");
      const state = window as typeof window & { analyticsEvents: ChunkifyPlayerAnalyticsEvent[] };
      state.analyticsEvents = [];
      const player = document.createElement("chunkify-player");
      player.muted = true;
      player.src = src;
      document.body.append(player);
      attachPlayerAnalytics(player, {
        videoId: "asset-same-format", includeEvents: ["view_ended"],
        destinations: [{ send(event) { state.analyticsEvents.push(event); } }],
      });
    }, from);

    const player = page.locator("chunkify-player");
    // With preload="metadata", WebKit loads no MP4 media data before play().
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(1);
    await player.evaluate((element: ChunkifyPlayer) => element.media.play());
    await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
      element.media.seeking ? 0 : element.media.currentTime)).toBeGreaterThan(1);
    // The same element is reused, so its position is already reset when analytics ends the view.
    const positionBeforeSwitch = await player.evaluate((element: ChunkifyPlayer, src) => {
      const position = element.media.currentTime;
      element.src = src;
      return position;
    }, to);
    await expect.poll(() => page.evaluate(() => (
      window as typeof window & { analyticsEvents: ChunkifyPlayerAnalyticsEvent[] }
    ).analyticsEvents.length)).toBe(1);
    const ended = await page.evaluate(() => (
      window as typeof window & { analyticsEvents: ChunkifyPlayerAnalyticsEvent[] }
    ).analyticsEvents[0]!);
    expect(ended).toMatchObject({ event_name: "chunkify.video.view_ended", reason: "source_changed" });
    // Without a timeupdate after the reset, the last recorded position trails by one timeupdate interval,
    // 250 ms in Firefox. A slow CI runner can skip one, which makes it slightly more than 500 ms.
    const playhead = ended.playhead_seconds!;
    expect(playhead).toBeGreaterThan(0.5);
    expect(playhead).toBeLessThanOrEqual(positionBeforeSwitch);
    expect(positionBeforeSwitch - playhead).toBeLessThan(0.75);
    expect(ended.maximum_playhead_seconds).toBeGreaterThanOrEqual(playhead);
    expect(ended.played_ranges!.at(-1)!.end_seconds).toBeCloseTo(playhead, 5);
  });
}

test("the adapter records real HLS playback and then MP4 playback", async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  await page.waitForFunction(() => Boolean(customElements.get("chunkify-player")));
  await page.evaluate(async () => {
    const { attachPlayerAnalytics } = await import("@chunkify/player-analytics/player");
    const state = window as typeof window & {
      analyticsEvents: ChunkifyPlayerAnalyticsEvent[];
      analyticsSession: ReturnType<typeof attachPlayerAnalytics>;
    };
    state.analyticsEvents = [];
    const player = document.createElement("chunkify-player");
    player.muted = true;
    player.src = "/tests/fixtures/media/master.m3u8";
    document.body.append(player);
    state.analyticsSession = attachPlayerAnalytics(player, {
      videoId: "asset-real-playback",
      includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { state.analyticsEvents.push(event); } }],
    });
  });

  const player = page.locator("chunkify-player");
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.readyState)).toBeGreaterThanOrEqual(2);
  const hlsJsActive = await player.evaluate((element: ChunkifyPlayer) =>
    Boolean((element.media as ChunkifyPlayer["media"] & { api?: unknown }).api));
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { analyticsEvents: ChunkifyPlayerAnalyticsEvent[] }
  ).analyticsEvents.some((event) => event.event_name === "chunkify.video.view_started"))).toBe(true);
  // Switch after hls.js has settled any startup gap seek, so the position is a played position.
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) =>
    element.media.seeking ? 0 : element.media.currentTime)).toBeGreaterThan(0.5);
  const positionBeforeSwitch = await player.evaluate((element: ChunkifyPlayer) => {
    const position = element.media.currentTime;
    element.src = "/tests/fixtures/media/video.mp4";
    return position;
  });
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.localName)).toBe("video");
  await player.evaluate((element: ChunkifyPlayer) => element.media.play());
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { analyticsEvents: ChunkifyPlayerAnalyticsEvent[] }
  ).analyticsEvents.filter((event) => event.event_name === "chunkify.video.view_started").length)).toBe(2);
  await expect.poll(() => player.evaluate((element: ChunkifyPlayer) => element.media.currentTime)).toBeGreaterThan(0.1);
  const events = await page.evaluate(() => {
    const state = window as typeof window & {
      analyticsEvents: ChunkifyPlayerAnalyticsEvent[];
      analyticsSession: { destroy(): void };
    };
    state.analyticsSession.destroy();
    return state.analyticsEvents;
  });
  expect(events.map((event) => [event.event_name, event.reason, event.delivery_format])).toEqual([
    ["chunkify.video.view_started", null, "hls"],
    ["chunkify.video.view_ended", "source_changed", "hls"],
    ["chunkify.video.view_started", null, "file"],
    ["chunkify.video.view_ended", "destroyed", "file"],
  ]);
  if (hlsJsActive) {
    expect(events[1]).toMatchObject({
      connector_name: "hls.js",
      selected_rendition_width: 256, selected_rendition_height: 144,
    });
    expect(events[1]!.delivery_request_count).toBeGreaterThan(0);
    expect(events[1]!.delivery_transferred_bytes).toBeGreaterThan(0);
    expect(events[1]!.rendition_playing_time).toEqual([
      expect.objectContaining({ width: 256, height: 144, playing_time_ms: expect.any(Number) }),
    ]);
    expect(events[1]!.rendition_playing_time![0]!.playing_time_ms).toBeGreaterThan(0);
    expect(events[3]!.connector_name).toBe("html-media");
  }
  // The ending view keeps the position reached before the player cleared the old media.
  const endedPlayhead = events[1]!.playhead_seconds!;
  expect(endedPlayhead).toBeGreaterThan(0.5);
  expect(Math.abs(endedPlayhead - positionBeforeSwitch)).toBeLessThan(0.25);
  expect(events[1]!.maximum_playhead_seconds).toBeGreaterThanOrEqual(endedPlayhead);
  expect(events[1]!.played_ranges!.at(-1)!.end_seconds).toBeCloseTo(endedPlayhead, 5);
  expect(events[1]!.media_width_px).toBeGreaterThan(0);
  expect(events[1]!.media_height_px).toBeGreaterThan(0);
  expect(events[3]!.media_width_px).toBeGreaterThan(0);
  expect(events[3]!.media_height_px).toBeGreaterThan(0);
});

test("an external hls.js instance enriches an ordinary video", async ({ page, browserName }) => {
  await page.goto("/tests/fixtures/player.html");
  const supported = await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    return Hls.isSupported();
  });
  test.skip(!supported, `hls.js MediaSource playback is unavailable in ${browserName}`);

  await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    const { monitorHlsJs } = await import("@chunkify/player-analytics/hlsjs");
    const state = window as typeof window & {
      externalVideo: HTMLVideoElement;
      externalHls: InstanceType<typeof Hls>;
      externalEvents: ChunkifyPlayerAnalyticsEvent[];
      externalSession: ReturnType<typeof monitorHlsJs>;
    };
    state.externalVideo = document.createElement("video");
    state.externalVideo.muted = true;
    document.body.append(state.externalVideo);
    state.externalHls = new Hls();
    state.externalEvents = [];
    state.externalSession = monitorHlsJs(state.externalHls, {
      videoId: "asset-external",
      includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { state.externalEvents.push(event); } }],
    });
    state.externalSession.startAttempt();
    state.externalHls.attachMedia(state.externalVideo);
    state.externalHls.loadSource("/tests/fixtures/media/master.m3u8");
  });
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { externalVideo: HTMLVideoElement }
  ).externalVideo.readyState)).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => (
    window as typeof window & { externalVideo: HTMLVideoElement }
  ).externalVideo.play());
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { externalVideo: HTMLVideoElement }
  ).externalVideo.currentTime)).toBeGreaterThan(0.1);
  const events = await page.evaluate(() => {
    const state = window as typeof window & {
      externalEvents: ChunkifyPlayerAnalyticsEvent[];
      externalSession: { destroy(): void };
      externalHls: { destroy(): void };
    };
    state.externalSession.destroy();
    state.externalHls.destroy();
    return state.externalEvents;
  });
  // WebKit may report a real hls.js playback error and recover. Recovery must
  // not turn that error into a second view.
  const viewEvents = events.filter((event) => event.event_name !== "chunkify.video.playback_error");
  expect(viewEvents.map((event) => [event.event_name, event.reason])).toEqual([
    ["chunkify.video.view_started", null],
    ["chunkify.video.view_ended", "destroyed"],
  ]);
  expect(new Set(events.map((event) => event.view_id)).size).toBe(1);
  expect(viewEvents[1]).toMatchObject({
    connector_name: "hls.js",
    selected_rendition_width: 256, selected_rendition_height: 144,
  });
  expect(viewEvents[1]!.delivery_request_count).toBeGreaterThan(0);
  expect(viewEvents[1]!.rendition_playing_time).toEqual([
    expect.objectContaining({ width: 256, height: 144, playing_time_ms: expect.any(Number) }),
  ]);
  expect(viewEvents[1]!.rendition_playing_time![0]!.playing_time_ms).toBeGreaterThan(0);
});

test("the hls.js adapter follows media that was attached earlier or changes later", async ({ page, browserName }) => {
  await page.goto("/tests/fixtures/player.html");
  const supported = await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    return Hls.isSupported();
  });
  test.skip(!supported, `hls.js MediaSource playback is unavailable in ${browserName}`);

  const events = await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    const { monitorHlsJs } = await import("@chunkify/player-analytics/hlsjs");
    const first = document.createElement("video");
    const second = document.createElement("video");
    document.body.append(first, second);
    const hls = new Hls();
    hls.attachMedia(first);
    const records: ChunkifyPlayerAnalyticsEvent[] = [];
    const session = monitorHlsJs(hls, {
      videoId: "asset-reattach", includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { records.push(event); } }],
    });
    first.dispatchEvent(new Event("play"));
    first.dispatchEvent(new Event("playing"));
    first.dispatchEvent(new Event("emptied"));
    first.dispatchEvent(new Event("loadstart"));
    hls.detachMedia();
    hls.attachMedia(second);
    second.dispatchEvent(new Event("play"));
    hls.destroy();
    session.destroy();
    second.dispatchEvent(new Event("play"));
    return records;
  });
  expect(events.map((event) => [event.event_name, event.reason])).toEqual([
    ["chunkify.video.view_started", null],
    ["chunkify.video.view_ended", "source_changed"],
    ["chunkify.video.view_started", null],
    ["chunkify.video.view_ended", "destroyed"],
  ]);
});

test("hls.js recovery on the same video keeps one view", async ({ page, browserName }) => {
  await page.goto("/tests/fixtures/player.html");
  const supported = await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    return Hls.isSupported();
  });
  test.skip(!supported, `hls.js MediaSource playback is unavailable in ${browserName}`);

  const events = await page.evaluate(async () => {
    const { Hls } = await import("hls-video-element");
    const { monitorHlsJs } = await import("@chunkify/player-analytics/hlsjs");
    const video = document.createElement("video");
    document.body.append(video);
    const hls = new Hls();
    const records: ChunkifyPlayerAnalyticsEvent[] = [];
    const session = monitorHlsJs(hls, {
      videoId: "asset-recovery", includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { records.push(event); } }],
    });
    session.startAttempt();
    hls.attachMedia(video);
    video.dispatchEvent(new Event("playing"));
    hls.recoverMediaError();
    video.dispatchEvent(new Event("playing"));
    session.destroy();
    hls.destroy();
    return records;
  });
  expect(events.map((event) => [event.event_name, event.reason])).toEqual([
    ["chunkify.video.view_started", null],
    ["chunkify.video.view_ended", "destroyed"],
  ]);
});

test("Shaka load boundaries keep one view per attempt and restore quality observation", async ({ page }) => {
  await page.goto("/tests/fixtures/player.html");
  const result = await page.evaluate(async () => {
    const { monitorShaka } = await import("@chunkify/player-analytics/shaka");
    const video = document.createElement("video");
    video.style.cssText = "width:480px;height:270px";
    document.body.append(video);
    class ShakaFixture extends EventTarget {
      observingQuality = false;
      getMediaElement() { return video; }
      getConfiguration() { return { streaming: { observeQualityChanges: this.observingQuality } }; }
      configure(config: { streaming: { observeQualityChanges: boolean } }) {
        this.observingQuality = config.streaming.observeQualityChanges;
        return true;
      }
    }
    const shaka = new ShakaFixture();
    const records: ChunkifyPlayerAnalyticsEvent[] = [];
    const session = monitorShaka(shaka, {
      videoId: "shaka-loads", includeEvents: ["view_started", "view_snapshot", "playback_error", "view_ended"], destinations: [{ send(event) { records.push(event); } }],
    });
    const enabled = shaka.observingQuality;
    shaka.dispatchEvent(new Event("loading"));
    video.dispatchEvent(new Event("emptied"));
    video.dispatchEvent(new Event("loadstart"));
    shaka.dispatchEvent(Object.assign(new Event("downloadcompleted"), {
      response: { data: new Uint8Array(4), timeMs: 2 },
    }));
    video.dispatchEvent(new Event("playing"));
    shaka.dispatchEvent(new Event("unloading"));
    shaka.dispatchEvent(new Event("loading"));
    video.dispatchEvent(new Event("emptied"));
    shaka.dispatchEvent(Object.assign(new Event("error"), {
      detail: { severity: 2, category: 1, code: 1002 },
    }));
    shaka.dispatchEvent(new Event("unloading"));
    session.destroy();
    return {
      enabled, restored: shaka.observingQuality,
      events: records.map((event) => ({ name: event.event_name, reason: event.reason,
        outcome: event.startup_outcome, category: event.error_category,
        requests: event.delivery_request_count, bytes: event.delivery_transferred_bytes,
        size: [event.player_width_px, event.player_height_px] })),
    };
  });
  expect(result).toEqual({
    enabled: true, restored: false, events: [
      { name: "chunkify.video.view_started", reason: null, outcome: null, category: null, requests: 0, bytes: 0, size: [480, 270] },
      { name: "chunkify.video.view_ended", reason: "source_changed", outcome: "started", category: null, requests: 1, bytes: 4, size: [480, 270] },
      { name: "chunkify.video.view_started", reason: null, outcome: null, category: null, requests: 0, bytes: 0, size: [480, 270] },
      { name: "chunkify.video.playback_error", reason: null, outcome: null, category: "network", requests: 0, bytes: 0, size: [480, 270] },
      { name: "chunkify.video.view_ended", reason: "source_changed", outcome: "failed_before_start", category: null, requests: 0, bytes: 0, size: [480, 270] },
    ],
  });
});
