import assert from "node:assert/strict";
import test from "node:test";
import { monitorHlsJs, createHlsJsConnector } from "@chunkify/player-analytics/hlsjs";

class FakeHls {
  static version = "1.7.3";
  static Events = {
    MANIFEST_LOADED: "manifest", LEVEL_LOADED: "level", AUDIO_TRACK_LOADED: "audio",
    SUBTITLE_TRACK_LOADED: "subtitle", FRAG_LOADED: "fragment",
    LEVEL_SWITCHED: "switched", ERROR: "error",
  };
  static ErrorTypes = {
    NETWORK_ERROR: "networkError", MEDIA_ERROR: "mediaError",
    MUX_ERROR: "muxError", KEY_SYSTEM_ERROR: "keySystemError",
  };

  currentLevel = -1;
  levels = [
    { width: 256, height: 144, videoCodec: "avc1.42E01E", codecSet: "", bitrate: 250_000, frameRate: 24 },
    { width: 640, height: 360, videoCodec: "avc1.4D401E", codecSet: "", bitrate: 750_000, frameRate: 30 },
  ];
  listeners = new Map();

  on(event, listener) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener);
    this.listeners.set(event, listeners);
  }
  off(event, listener) { this.listeners.get(event)?.delete(listener); }
  emit(event, data) {
    for (const listener of this.listeners.get(event) ?? []) listener(event, data);
  }
}

test("hls.js connector records selected renditions, delivery and fatal errors, then detaches", () => {
  const hls = new FakeHls();
  const connector = createHlsJsConnector(hls);
  const errors = [];
  const renditions = [];
  const unsubscribe = connector.subscribeToErrors((error) => errors.push(error));
  const unsubscribeRenditions = connector.subscribeToRenditions((rendition) => renditions.push(rendition));
  const manifestStats = { loaded: 1000, loading: { start: 10, end: 30 } };
  const fragmentStats = { loaded: 500, loading: { start: 50, end: 60 } };

  hls.emit(FakeHls.Events.MANIFEST_LOADED, { stats: manifestStats });
  hls.emit(FakeHls.Events.LEVEL_LOADED, { stats: manifestStats });
  hls.emit(FakeHls.Events.FRAG_LOADED, { frag: { stats: fragmentStats } });
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 0 });
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 1 });
  hls.emit(FakeHls.Events.ERROR, { fatal: false, type: "networkError", details: "retry" });
  hls.emit(FakeHls.Events.ERROR, { fatal: true, type: "networkError", details: "manifestLoadError" });

  assert.deepEqual(connector.snapshot(), {
    renditionWidth: 640, renditionHeight: 360, renditionCodec: "avc1.4D401E",
    renditionBitrate: 750_000, renditionSwitchCount: 1,
    deliveryRequestCount: 2, deliveryTransferredBytes: 1500, deliveryDurationMs: 30,
  });
  assert.deepEqual(errors, [{ category: "network", code: "manifestLoadError", fatal: true }]);
  // hls.js only plays HLS, whatever the media element's blob: source shows.
  assert.equal(connector.deliveryFormat(), "hls");
  assert.deepEqual(renditions, [
    null,
    { width: 256, height: 144, codec: "avc1.42E01E", bitrate_bps: 250_000, frame_rate: 24 },
    { width: 640, height: 360, codec: "avc1.4D401E", bitrate_bps: 750_000, frame_rate: 30 },
  ]);
  assert.equal(connector.version, "1.7.3");

  unsubscribe();
  unsubscribeRenditions();
  connector.destroy();
  connector.destroy();
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 0 });
  assert.equal(connector.snapshot().renditionSwitchCount, 1);
  assert.equal([...hls.listeners.values()].every((listeners) => listeners.size === 0), true);
});

const previewTag = '#EXT-X-CHUNKIFY-RENDITION:TYPE=PREVIEW,BANDWIDTH=300000,AVERAGE-BANDWIDTH=200000,FRAME-RATE=29.970,RESOLUTION=320x180,CODECS="mp4a.40.2,avc1.64000d"';
const preview = { width: 320, height: 180, codec: "avc1.64000d", bitrate_bps: 300_000, frame_rate: 29.97, preview: true };

// hls.js keeps each loaded playlist on its level before announcing it.
function loadLevel(hls, level, tag) {
  const details = { m3u8: `#EXTM3U\n${tag}\n#EXT-X-VERSION:7\n#EXTINF:4,\n000001.m4s\n` };
  hls.levels[level].details = details;
  hls.emit(FakeHls.Events.LEVEL_LOADED, { level, stats: null, details });
}

test("hls.js connector reports the media a Chunkify rendition playlist serves", () => {
  const hls = new FakeHls();
  const connector = createHlsJsConnector(hls);
  const renditions = [];
  connector.subscribeToRenditions((rendition) => renditions.push(rendition));

  // Level 1 is advertised at 640x360 but still encoding: its playlist serves the preview.
  loadLevel(hls, 1, previewTag);
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 1 });
  // Level 0 is served by its own finished rendition with measured values.
  loadLevel(hls, 0, '#EXT-X-CHUNKIFY-RENDITION:TYPE=RENDITION,BANDWIDTH=180000,FRAME-RATE=24.000,RESOLUTION=256x144,CODECS="avc1.42c00c"');
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 0 });

  assert.deepEqual(renditions, [
    null,
    preview,
    { width: 256, height: 144, codec: "avc1.42c00c", bitrate_bps: 180_000, frame_rate: 24 },
  ]);
  assert.deepEqual(connector.snapshot(), {
    renditionWidth: 256, renditionHeight: 144, renditionCodec: "avc1.42c00c",
    renditionBitrate: 180_000, renditionSwitchCount: 1,
    deliveryRequestCount: 0, deliveryTransferredBytes: 0, deliveryDurationMs: 0,
  });

  // A growing preview reloads the same playlist; only a changed description is reported again.
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 1 });
  loadLevel(hls, 1, previewTag);
  loadLevel(hls, 1, "#EXT-X-CHUNKIFY-RENDITION:TYPE=PREVIEW");
  assert.deepEqual(renditions.slice(3), [
    preview,
    { width: null, height: null, codec: null, bitrate_bps: null, frame_rate: null, preview: true },
  ]);
  connector.destroy();
});

test("hls.js connector describes a playlist loaded before it was created", () => {
  const hls = new FakeHls();
  hls.levels[1].details = { m3u8: `#EXTM3U\n${previewTag}\n` };
  hls.currentLevel = 1;
  const connector = createHlsJsConnector(hls);
  const renditions = [];
  connector.subscribeToRenditions((rendition) => renditions.push(rendition));
  assert.deepEqual(renditions, [preview]);
  connector.destroy();
});

test("hls.js connector does not reuse a description after a new source replaces the levels", () => {
  const hls = new FakeHls();
  const connector = createHlsJsConnector(hls);
  const renditions = [];
  connector.subscribeToRenditions((rendition) => renditions.push(rendition));
  loadLevel(hls, 0, previewTag);
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 0 });

  // The next source's first level has no Chunkify tag and keeps its advertised values.
  hls.levels = new FakeHls().levels;
  loadLevel(hls, 0, "#EXT-X-TARGETDURATION:4");
  hls.emit(FakeHls.Events.LEVEL_SWITCHED, { level: 0 });
  assert.deepEqual(renditions.slice(0, 2), [null, preview]);
  // The repeated level switch reports the same description again; sessions ignore unchanged renditions.
  for (const rendition of renditions.slice(2)) {
    assert.deepEqual(rendition, { width: 256, height: 144, codec: "avc1.42E01E", bitrate_bps: 250_000, frame_rate: 24 });
  }
  assert.equal(renditions.length > 2, true);
  connector.destroy();
});

test("hls.js analytics validates options before an engine attaches media", () => {
  const hls = new FakeHls();
  assert.throws(() => monitorHlsJs(hls, {
    videoId: "", destinations: [{ send() {} }],
  }), /non-empty videoId/);
  assert.equal(hls.listeners.size, 0);
});

test("hls.js analytics keeps the startup options when hls.js attaches new media", () => {
  class AttachingHls extends FakeHls {
    static Events = { ...FakeHls.Events, MEDIA_ATTACHING: "attaching", MEDIA_DETACHING: "detaching", DESTROYING: "destroying" };
  }
  const fakeMedia = () => Object.assign(new EventTarget(), { duration: 10, currentTime: 0, src: "", currentSrc: "",
    ownerDocument: { defaultView: null } });
  const hls = new AttachingHls();
  hls.media = fakeMedia();
  const custom = { plan: "premium", seats: 5 };
  const events = [];
  const late = [];
  const destinations = [{ send(event) { events.push(event); } }];
  const includeEvents = ["view_started"];
  // Each field is read once and validated once, even across media changes.
  let reads = 0;
  const options = { videoId: "hls-custom", custom, destinations, get includeEvents() { reads++; return includeEvents; } };
  const session = monitorHlsJs(hls, options);
  session.startAttempt();
  custom.plan = ""; // Invalid now, and the options are fixed at startup anyway.
  destinations.push({ send(event) { late.push(event); } });
  includeEvents.push("view_ended");
  options.videoId = "changed";
  hls.media = fakeMedia();
  hls.emit(AttachingHls.Events.MEDIA_ATTACHING, {});
  session.startAttempt();
  session.destroy();
  const started = events.filter((event) => event.event_name === "chunkify.video.view_started");
  assert.equal(started.length, 2);
  for (const event of started) assert.deepEqual(event.custom, { plan: "premium", seats: 5 });
  assert.deepEqual(events.map((event) => [event.event_name, event.video_id]),
    [["chunkify.video.view_started", "hls-custom"], ["chunkify.video.view_started", "hls-custom"]]);
  assert.deepEqual(late, []);
  assert.equal(reads, 1);
});
