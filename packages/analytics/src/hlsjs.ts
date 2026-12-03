import type Hls from "hls.js";
import type {
  AudioTrackLoadedData, ErrorData, FragLoadedData, LevelLoadedData,
  LevelSwitchedData, LoaderStats, ManifestLoadedData, SubtitleTrackLoadedData,
} from "hls.js";
import { attachAnalyticsWithManagedSource, type AnalyticsConnector, type AnalyticsConnectorError,
  type AnalyticsConnectorSnapshot, type AnalyticsCustomDimensions, type AnalyticsCustomValues, type AnalyticsOptions, type AnalyticsRendition,
  type AnalyticsSession } from "./core.js";
import { fixedAnalyticsOptions } from "./options.js";

export interface HlsJsAnalyticsConnector extends AnalyticsConnector {
  destroy(): void;
}

// Chunkify playlists name the media they serve. A master can advertise a
// rendition that is still being encoded; its playlist then serves the preview
// or a smaller rendition, so the level's advertised values describe other media.
const servedRenditionTag = "#EXT-X-CHUNKIFY-RENDITION:";
const videoCodec = /^(avc[13]|hvc1|hev1|av01|vp0?[89]|dv[ah][1ev])\b/i;

function attributeList(text: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of text.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
    attributes.set(match[1]!, match[2]!.replace(/^"(.*)"$/, "$1"));
  }
  return attributes;
}

function positive(value: string | undefined): number | null {
  const number = value === undefined || value === "" ? NaN : Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** The media a level playlist serves, or null when it does not describe it. */
function servedRendition(playlist: string | undefined): AnalyticsRendition | null {
  const line = playlist?.split(/\r?\n/).find((text) => text.startsWith(servedRenditionTag));
  if (!line) return null;
  const attributes = attributeList(line.slice(servedRenditionTag.length));
  const [width, height] = (attributes.get("RESOLUTION") ?? "").split("x");
  const codec = (attributes.get("CODECS") ?? "").split(",").map((value) => value.trim())
    .find((value) => videoCodec.test(value));
  const rendition: AnalyticsRendition = {
    width: positive(width),
    height: positive(height),
    codec: codec || null,
    bitrate_bps: positive(attributes.get("BANDWIDTH")),
    frame_rate: positive(attributes.get("FRAME-RATE")),
  };
  if (attributes.get("TYPE") === "PREVIEW") rendition.preview = true;
  return rendition;
}

type HlsJsSnapshot = AnalyticsConnectorSnapshot & {
  renditionSwitchCount: number;
  deliveryRequestCount: number;
  deliveryTransferredBytes: number;
  deliveryDurationMs: number;
};

/** Observe an hls.js instance without changing its playback configuration. */
export function createHlsJsConnector(hls: Hls): HlsJsAnalyticsConnector {
  const HlsClass = hls.constructor as typeof Hls;
  const snapshot: HlsJsSnapshot = {
    renditionWidth: null, renditionHeight: null, renditionCodec: null, renditionBitrate: null,
    renditionSwitchCount: 0, deliveryRequestCount: 0, deliveryTransferredBytes: 0,
    deliveryDurationMs: 0,
  };
  const seenStats = new WeakSet<object>();
  const errorListeners = new Set<(error: AnalyticsConnectorError) => void>();
  const renditionListeners = new Set<(rendition: AnalyticsRendition | null) => void>();
  let selectedLevel: number | null = null;
  let currentRendition: AnalyticsRendition | null = null;
  let destroyed = false;

  // hls.js keeps each level's loaded playlist on the level, which a new source replaces. Reading it
  // there also describes playlists that loaded before this connector was created.
  const describeLevel = (level: number, playlist?: string): AnalyticsRendition | null => {
    const rendition = hls.levels[level];
    if (!rendition) return null;
    return servedRendition(playlist ?? rendition.details?.m3u8) ?? {
      width: rendition.width || null,
      height: rendition.height || null,
      codec: rendition.videoCodec || rendition.codecSet || null,
      bitrate_bps: rendition.bitrate || null,
      frame_rate: rendition.frameRate || null,
    };
  };
  const selectLevel = (level: number, playlist?: string) => {
    const next = describeLevel(level, playlist);
    if (!next) return;
    if (selectedLevel !== null && selectedLevel !== level) snapshot.renditionSwitchCount++;
    selectedLevel = level;
    currentRendition = next;
    snapshot.renditionWidth = currentRendition.width;
    snapshot.renditionHeight = currentRendition.height;
    snapshot.renditionCodec = currentRendition.codec;
    snapshot.renditionBitrate = currentRendition.bitrate_bps;
    for (const listener of renditionListeners) listener(currentRendition);
  };
  if (hls.currentLevel >= 0) selectLevel(hls.currentLevel);

  const recordStats = (stats: LoaderStats | null | undefined) => {
    if (!stats || seenStats.has(stats)) return;
    seenStats.add(stats);
    const bytes = Number.isFinite(stats.loaded) && stats.loaded >= 0 ? stats.loaded : 0;
    const elapsed = stats.loading.end - stats.loading.start;
    snapshot.deliveryRequestCount++;
    snapshot.deliveryTransferredBytes += bytes;
    if (Number.isFinite(elapsed) && elapsed > 0) snapshot.deliveryDurationMs += elapsed;
  };
  const onManifestLoaded = (_event: unknown, data: ManifestLoadedData) => recordStats(data.stats);
  const onLevelLoaded = (_event: unknown, data: LevelLoadedData) => {
    recordStats(data.stats);
    if (data.level !== selectedLevel) return;
    // A growing preview reloads its playlist; report it again only when the description changes.
    const playlist = data.details?.m3u8;
    if (JSON.stringify(describeLevel(data.level, playlist)) !== JSON.stringify(currentRendition)) {
      selectLevel(data.level, playlist);
    }
  };
  const onAudioTrackLoaded = (_event: unknown, data: AudioTrackLoadedData) => recordStats(data.stats);
  const onSubtitleTrackLoaded = (_event: unknown, data: SubtitleTrackLoadedData) => recordStats(data.stats);
  const onFragLoaded = (_event: unknown, data: FragLoadedData) => recordStats(data.part?.stats ?? data.frag.stats);
  const onLevelSwitched = (_event: unknown, data: LevelSwitchedData) => selectLevel(data.level);
  const onError = (_event: unknown, data: ErrorData) => {
    if (!data.fatal) return;
    const category = data.type === HlsClass.ErrorTypes.NETWORK_ERROR ? "network"
      : data.type === HlsClass.ErrorTypes.MEDIA_ERROR || data.type === HlsClass.ErrorTypes.MUX_ERROR ? "decode"
      : data.type === HlsClass.ErrorTypes.KEY_SYSTEM_ERROR ? "unsupported" : "unknown";
    for (const listener of errorListeners) listener({ category, code: data.details, fatal: true });
  };

  hls.on(HlsClass.Events.MANIFEST_LOADED, onManifestLoaded);
  hls.on(HlsClass.Events.LEVEL_LOADED, onLevelLoaded);
  hls.on(HlsClass.Events.AUDIO_TRACK_LOADED, onAudioTrackLoaded);
  hls.on(HlsClass.Events.SUBTITLE_TRACK_LOADED, onSubtitleTrackLoaded);
  hls.on(HlsClass.Events.FRAG_LOADED, onFragLoaded);
  hls.on(HlsClass.Events.LEVEL_SWITCHED, onLevelSwitched);
  hls.on(HlsClass.Events.ERROR, onError);

  return {
    name: "hls.js", version: HlsClass.version,
    playerName: "hls.js", playerVersion: HlsClass.version,
    snapshot: () => ({ ...snapshot }),
    deliveryFormat: () => "hls",
    subscribeToErrors(listener) {
      errorListeners.add(listener);
      return () => { errorListeners.delete(listener); };
    },
    subscribeToRenditions(listener) {
      renditionListeners.add(listener);
      listener(currentRendition);
      return () => { renditionListeners.delete(listener); };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      hls.off(HlsClass.Events.MANIFEST_LOADED, onManifestLoaded);
      hls.off(HlsClass.Events.LEVEL_LOADED, onLevelLoaded);
      hls.off(HlsClass.Events.AUDIO_TRACK_LOADED, onAudioTrackLoaded);
      hls.off(HlsClass.Events.SUBTITLE_TRACK_LOADED, onSubtitleTrackLoaded);
      hls.off(HlsClass.Events.FRAG_LOADED, onFragLoaded);
      hls.off(HlsClass.Events.LEVEL_SWITCHED, onLevelSwitched);
      hls.off(HlsClass.Events.ERROR, onError);
      errorListeners.clear();
      renditionListeners.clear();
    },
  };
}

/** Follow an hls.js instance as it attaches to or detaches from media. */
export function monitorHlsJs<Custom extends AnalyticsCustomValues<Custom> = AnalyticsCustomDimensions>(
  hls: Hls, initialOptions: AnalyticsOptions<Custom>):
  Pick<AnalyticsSession, "startAttempt" | "sourceChanged" | "destroy"> {
  // Sessions for later media elements reuse the options as they were at startup.
  const options = fixedAnalyticsOptions(initialOptions);
  const HlsClass = hls.constructor as typeof Hls;
  let media: HTMLMediaElement | null = null;
  let session: AnalyticsSession | null = null;
  let connector: HlsJsAnalyticsConnector | null = null;
  let pendingAttempt = false;
  let destroyed = false;

  const releaseMedia = (sourceChanged: boolean) => {
    const previousSession = session;
    const previousConnector = connector;
    media = null;
    session = null;
    connector = null;
    if (sourceChanged) previousSession?.sourceChanged();
    previousSession?.destroy();
    previousConnector?.destroy();
  };
  const attachMedia = () => {
    const nextMedia = hls.media;
    if (destroyed || !nextMedia || nextMedia === media) return;
    if (media) releaseMedia(true);
    const nextSession = attachAnalyticsWithManagedSource(nextMedia, options);
    media = nextMedia;
    session = nextSession;
    try {
      connector = createHlsJsConnector(hls);
      nextSession.setConnector(connector);
    } catch {
      // An engine measurement failure must not prevent media playback analytics.
    }
    if (pendingAttempt) {
      pendingAttempt = false;
      nextSession.startAttempt();
    }
  };
  const onMediaAttaching = () => attachMedia();
  const onMediaDetaching = () => {
    // hls.js can detach and reattach the same media synchronously while
    // recovering an error or recreating its MediaSource. That is one view.
    queueMicrotask(() => {
      if (!destroyed && !hls.media) releaseMedia(true);
    });
  };
  const onDestroying = () => destroy();
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    hls.off(HlsClass.Events.MEDIA_ATTACHING, onMediaAttaching);
    hls.off(HlsClass.Events.MEDIA_DETACHING, onMediaDetaching);
    hls.off(HlsClass.Events.DESTROYING, onDestroying);
    releaseMedia(false);
    pendingAttempt = false;
  }

  hls.on(HlsClass.Events.MEDIA_ATTACHING, onMediaAttaching);
  hls.on(HlsClass.Events.MEDIA_DETACHING, onMediaDetaching);
  hls.on(HlsClass.Events.DESTROYING, onDestroying);
  attachMedia();
  return {
    startAttempt() {
      if (destroyed) return;
      if (session) session.startAttempt();
      else pendingAttempt = true;
    },
    sourceChanged() {
      if (destroyed) return;
      pendingAttempt = false;
      session?.sourceChanged();
    },
    destroy,
  };
}
