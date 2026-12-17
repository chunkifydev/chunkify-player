import { Hls, type HlsVideoElement } from "hls-video-element";
import {
  createPlayerTheme,
  defaultPlayerTheme,
  resolvePlayerTheme,
  syncPlayerTheme,
} from "./theme.js";
import { PlayerAnalytics, analyticsAttributes, isAnalyticsAttribute, readCustom, writeCustom,
  type AnalyticsAttribute, type PlayerAnalyticsCustom } from "./analytics.js";

export { registerPlayerTheme } from "./theme.js";
export { defaultAnalyticsEndpoint, type PlayerAnalyticsCustom } from "./analytics.js";

export type ChunkifyMediaElement = HTMLVideoElement;
export type PlayerAspectRatio = "portrait" | "landscape";
export type PlayerCredentials = "include";
export type PlaybackEngine = "native" | "hlsjs";
export type WatermarkPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

const watermarkPositions: readonly WatermarkPosition[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
const defaultWatermarkPosition: WatermarkPosition = "top-right";
const defaultWatermarkOffset = 3;
const maxWatermarkOffset = 20;
const defaultWatermarkOpacity = 1;
const defaultWatermarkSize = 100;
const minWatermarkSize = 1;
const maxWatermarkSize = 300;
const watermarkAttributes = ["watermark-src", "watermark-position", "watermark-offset", "watermark-size",
  "watermark-opacity", "watermark-autohide"] as const;
type WatermarkAttribute = typeof watermarkAttributes[number];
const brandAttributes = ["brand-src", "brand-href", "brand-label"] as const;
type BrandAttribute = typeof brandAttributes[number];
// Controller states that show or hide the controls, and breakpoints that resize them.
const watermarkControllerAttributes = [
  "userinactive", "mediapaused", "mediaiscasting", "mediaisairplaying",
  "breakpointxxs", "breakpointxs", "breakpointsm", "breakpointmd", "breakpointlg", "breakpointxl",
];

const errorMessages = {
  "invalid-credentials": "Use include for credentials, or omit the attribute.",
  "network-error": "The video could not load. Check the source URL and access permissions.",
  "decode-error": "The browser could not decode this video.",
  "unsupported-source": "The browser could not play this video source.",
  "playback-failed": "Video playback failed.",
} as const;

export type PlaybackErrorCode = keyof typeof errorMessages;
export interface PlaybackErrorDetail {
  code: PlaybackErrorCode;
  message: string;
  engine: PlaybackEngine | null;
}

const mediaAttributes = [
  "autoplay", "crossorigin", "loop", "muted", "playsinline", "poster", "preload", "src",
] as const;

const themeAttributes = [
  "controls", "autoseektolive", "primary-color", "secondary-color", "accent-color",
] as const;

const playerAttributes = [
  ...mediaAttributes, ...themeAttributes, "credentials", "theme", "thumbnails", "type",
  "cap-rendition-to-player-size",
] as const;

const mediaEvents = [
  "abort", "canplay", "canplaythrough", "durationchange", "emptied", "ended",
  "error", "loadeddata", "loadedmetadata", "loadstart", "pause", "play", "playing",
  "progress", "ratechange", "resize", "seeked", "seeking", "stalled", "suspend",
  "timeupdate", "volumechange", "waiting",
] as const;

function isHlsSource(source: string, type: string | null): boolean {
  if (!source) return false;
  const mimeType = type?.split(";", 1)[0]?.trim().toLowerCase();
  if (mimeType) return mimeType === "application/vnd.apple.mpegurl" || mimeType === "application/x-mpegurl";
  try {
    return new URL(source, document.baseURI).pathname.toLowerCase().endsWith(".m3u8");
  } catch {
    return false;
  }
}

function isWatermarkAttribute(attribute: string): attribute is WatermarkAttribute {
  return (watermarkAttributes as readonly string[]).includes(attribute);
}

function isBrandAttribute(attribute: string): attribute is BrandAttribute {
  return (brandAttributes as readonly string[]).includes(attribute);
}

/** Only https URLs and data:image URLs can be shown, so other schemes never load. */
function imageSource(value: string | null): string | null {
  const source = value?.trim();
  if (!source) return null;
  if (/^data:image\//i.test(source)) return source;
  try {
    const url = new URL(source, document.baseURI);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Only http and https links are followed, so scripts and other schemes never run. */
function linkTarget(value: string | null): string | null {
  const target = value?.trim();
  if (!target) return null;
  try {
    const url = new URL(target, document.baseURI);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function isMediaAttribute(
  attribute: typeof playerAttributes[number],
): attribute is typeof mediaAttributes[number] {
  return (mediaAttributes as readonly string[]).includes(attribute);
}

function isThemeAttribute(
  attribute: typeof playerAttributes[number],
): attribute is typeof themeAttributes[number] {
  return (themeAttributes as readonly string[]).includes(attribute);
}

export class ChunkifyPlayer extends HTMLElement {
  static observedAttributes = [
    ...playerAttributes, ...analyticsAttributes, ...watermarkAttributes, ...brandAttributes,
  ];

  declare addEventListener: ((
    type: "playback-error",
    listener: ((this: ChunkifyPlayer, event: CustomEvent<PlaybackErrorDetail>) => void) | null,
    options?: boolean | AddEventListenerOptions,
  ) => void) & HTMLElement["addEventListener"];

  declare removeEventListener: ((
    type: "playback-error",
    listener: ((this: ChunkifyPlayer, event: CustomEvent<PlaybackErrorDetail>) => void) | null,
    options?: boolean | EventListenerOptions,
  ) => void) & HTMLElement["removeEventListener"];

  #media: ChunkifyMediaElement;
  #theme: ReturnType<typeof createPlayerTheme>;
  #themeName = defaultPlayerTheme;
  #analytics = new PlayerAnalytics(this);
  #pendingHlsSource: number | undefined;
  #hlsCleanup: (() => void) | null = null;
  #failedMedia: ChunkifyMediaElement | null = null;
  #playbackGeneration = 0;
  #firstHlsPlayPending = false;
  #soughtBeforeFirstHlsPlay = false;
  #earlySeekRatio: number | null = null;
  #earlySeekPosition: number | null = null;
  #backgroundPlayback = false;
  #backgroundResumePosition: number | null = null;
  #backgroundResumeAttempt = 0;
  #seekWatchdog: ReturnType<typeof setTimeout> | undefined;
  #seekRetries = 0;
  #visibilityDocument: Document | null = null;
  #onVisibilityChange = () => {
    this.#cancelBackgroundPlayback();
    this.#backgroundPlayback = this.ownerDocument.hidden && !this.#media.paused
      && !this.#media.ended && !this.#media.error;
  };
  #watermarkLayer = document.createElement("div");
  #watermark = document.createElement("img");
  #watermarkController: HTMLElement | null = null;
  #watermarkControllerObserver = new MutationObserver(() => this.#syncWatermarkClearance());
  #watermarkResizeObserver = new ResizeObserver(() => this.#syncWatermarkClearance());
  #brand = document.createElement("a");
  #brandLogo = document.createElement("img");
  #mirroredTracks = new Map<HTMLTrackElement, HTMLTrackElement>();
  #thumbnailTrack = document.createElement("track");
  #trackObserver = new MutationObserver((records) => {
    let tracksChanged = false;
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof HTMLTrackElement
        && record.target.parentElement === this) {
        const mirroredTrack = this.#mirroredTracks.get(record.target);
        if (!mirroredTrack) {
          tracksChanged = true;
        } else if (record.attributeName && !record.target.hasAttribute(record.attributeName)
          && this.#media.localName === "hls-video") {
          this.#syncTrackAttributes(record.target, mirroredTrack);
          this.#removeHlsNativeTrackAttribute(record.target, record.attributeName);
        } else {
          this.#syncTrackAttributes(record.target, mirroredTrack);
        }
        if (record.attributeName === "kind" || record.attributeName === "label") {
          tracksChanged = true;
        }
      }
      if (record.type === "childList" && record.target === this
        && [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof HTMLTrackElement)) {
        tracksChanged = true;
      }
    }
    if (tracksChanged) this.#syncTracks();
  });
  #forwardMediaEvent = (event: Event) => {
    const media = event.currentTarget as ChunkifyMediaElement;
    if (media !== this.#media) return;
    if (event.type === "play" && !media.paused && this.ownerDocument.hidden) {
      this.#backgroundPlayback = true;
    }
    if (event.type === "pause") this.#resumeBackgroundPlayback(media);
    if (event.type === "emptied" || event.type === "loadstart"
      || event.type === "ended" || event.type === "error") {
      this.#cancelBackgroundPlayback();
    }
    if (event.type === "durationchange") this.#applyEarlySeekRatio(media);
    if (event.type === "seeking") this.#watchSeek(media);
    if (event.type === "seeked" || event.type === "emptied" || event.type === "loadstart") this.#cancelSeekWatchdog();
    if (event.type === "seeking" && this.#firstHlsPlayPending && media.paused) {
      this.#soughtBeforeFirstHlsPlay = true;
    }
    if ((event.type === "play" || event.type === "playing")
      && this.#firstHlsPlayPending && media.seekable.length) {
      this.#firstHlsPlayPending = false;
      const start = media.seekable.start(0);
      if (!this.autoSeekToLive && !this.#soughtBeforeFirstHlsPlay
        && this.#engineFor(media) === "native" && media.currentTime > start + 1) {
        media.currentTime = start;
      }
    }
    const generation = this.#playbackGeneration;
    const mediaError = event.type === "error" ? media.error : null;
    this.dispatchEvent(new Event(event.type));
    if (!mediaError) return;
    const errorCode = mediaError.code;
    globalThis.setTimeout(() => {
      if (!this.isConnected || this.#playbackGeneration !== generation
        || this.#media !== media || this.#failedMedia === media) return;
      this.#fail(errorCode === 2 ? "network-error"
        : errorCode === 3 ? "decode-error"
        : errorCode === 4 ? "unsupported-source"
        : "playback-failed", this.#engineFor(media));
    }, 0);
  };

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host {
          display: block;
          overflow: hidden;
        }
        :host([aspect-ratio="portrait"]) {
          aspect-ratio: 9 / 16;
        }
        :host([aspect-ratio="landscape"]) {
          aspect-ratio: 16 / 9;
        }
        media-theme,
        video,
        hls-video {
          display: block;
          width: 100%;
          height: 100%;
        }
        video,
        hls-video {
          object-fit: var(--media-object-fit, contain);
          object-position: var(--media-object-position, 50% 50%);
        }
        /* Covers the controller so the logo is sized and placed against the player, not its content. */
        .watermark-layer {
          position: absolute;
          inset: 0;
          container-type: size;
          overflow: hidden;
          pointer-events: none;
        }
        .watermark-layer[hidden] {
          display: none;
        }
        /*
         * Sized by height so square logos and wide wordmarks read at the same scale.
         * Very wide logos are capped and fit inside three times that height.
         * At its default scale of 1 the logo is 10% of the player's smaller side,
         * between 24px and 160px tall; the scale multiplies all three.
         */
        .watermark {
          --watermark-offset: var(--chunkify-watermark-offset, 3cqmin);
          --watermark-scale: var(--chunkify-watermark-scale, 1);
          position: absolute;
          width: auto;
          height: clamp(calc(var(--watermark-scale) * 24px), calc(var(--watermark-scale) * 10cqmin),
            calc(var(--watermark-scale) * 160px));
          max-width: clamp(calc(var(--watermark-scale) * 48px), calc(var(--watermark-scale) * 30cqmin),
            calc(var(--watermark-scale) * 480px));
          object-fit: contain;
          pointer-events: none;
          user-select: none;
          -webkit-user-drag: none;
          opacity: var(--chunkify-watermark-opacity, 1);
          transition: translate 0.25s ease;
        }
        .watermark[data-position="top-left"] {
          top: var(--watermark-offset);
          left: var(--watermark-offset);
          object-position: left top;
        }
        .watermark[data-position="top-right"] {
          top: var(--watermark-offset);
          right: var(--watermark-offset);
          object-position: right top;
        }
        .watermark[data-position="bottom-left"] {
          bottom: var(--watermark-offset);
          left: var(--watermark-offset);
          object-position: left bottom;
        }
        .watermark[data-position="bottom-right"] {
          bottom: var(--watermark-offset);
          right: var(--watermark-offset);
          object-position: right bottom;
        }
        /* Keep the logo clear of the controls while they are shown. */
        .watermark-layer[data-controls-visible] .watermark[data-position^="top-"] {
          translate: 0 var(--chunkify-watermark-top-clearance, 0px);
        }
        .watermark-layer[data-controls-visible] .watermark[data-position^="bottom-"] {
          translate: 0 calc(-1 * var(--chunkify-watermark-bottom-clearance, 0px));
        }
        /* A logo in the control bar, after the fullscreen button. */
        .brand {
          flex: none;
          display: inline-flex;
          align-items: center;
          box-sizing: border-box;
          height: 36px;
          margin-left: 4px;
          padding: 0 6px;
          border-radius: 6px;
          color: inherit;
          opacity: 0.9;
          transition: opacity 0.15s ease;
        }
        .brand[hidden] {
          display: none;
        }
        .brand[href]:hover {
          opacity: 1;
        }
        .brand:focus-visible {
          outline: 2px solid var(--media-primary-color, white);
          outline-offset: -2px;
        }
        .brand-logo {
          display: block;
          height: var(--chunkify-brand-height, 20px);
          width: auto;
          max-width: var(--chunkify-brand-max-width, 96px);
          object-fit: contain;
          user-select: none;
          -webkit-user-drag: none;
        }
      </style>
    `;
    this.#theme = createPlayerTheme(this.#themeName);
    this.#media = this.#createMedia("video");
    this.#watermarkLayer.className = "watermark-layer";
    this.#watermarkLayer.slot = "watermark";
    this.#watermarkLayer.hidden = true;
    this.#watermark.className = "watermark";
    this.#watermark.setAttribute("part", "watermark");
    this.#watermark.alt = "";
    this.#watermark.draggable = false;
    this.#watermark.decoding = "async";
    // Load the logo without crossorigin so its host does not need CORS headers.
    this.#watermark.addEventListener("load", () => {
      if (!this.#watermark.hasAttribute("src")) return;
      this.#watermarkLayer.hidden = false;
      this.#bindWatermarkController();
    });
    this.#watermark.addEventListener("error", () => {
      this.#watermarkLayer.hidden = true;
      this.#bindWatermarkController();
    });
    this.#watermarkLayer.append(this.#watermark);
    this.#brand.className = "brand";
    this.#brand.slot = "brand";
    this.#brand.hidden = true;
    this.#brand.setAttribute("part", "brand");
    this.#brandLogo.className = "brand-logo";
    this.#brandLogo.setAttribute("part", "brand-logo");
    this.#brandLogo.alt = "";
    this.#brandLogo.draggable = false;
    this.#brandLogo.decoding = "async";
    this.#brandLogo.addEventListener("load", () => {
      if (this.#brandLogo.hasAttribute("src")) this.#brand.hidden = false;
    });
    this.#brandLogo.addEventListener("error", () => { this.#brand.hidden = true; });
    this.#brand.append(this.#brandLogo);
    this.#theme.append(this.#media, this.#watermarkLayer, this.#brand);
    root.append(this.#theme);
    // Media Chrome's controller handles the request first, then it reaches the player.
    this.addEventListener("mediaseekrequest", this.#onSeekRequest);
  }

  get media(): ChunkifyMediaElement {
    return this.#media;
  }

  /** Reload the current source after a playback failure. */
  retry(): boolean {
    if (!this.isConnected || !this.src || this.#failedMedia !== this.#media
      || (this.hasAttribute("credentials") && this.credentials === null)) return false;
    this.#syncMedia("src");
    return true;
  }

  get src(): string { return this.getAttribute("src") ?? ""; }
  set src(value: string | null | undefined) { this.#setStringAttribute("src", value); }

  get type(): string { return this.getAttribute("type") ?? ""; }
  set type(value: string | null | undefined) { this.#setStringAttribute("type", value); }

  get poster(): string { return this.getAttribute("poster") ?? ""; }
  set poster(value: string | null | undefined) { this.#setStringAttribute("poster", value); }

  get thumbnails(): string { return this.getAttribute("thumbnails") ?? ""; }
  set thumbnails(value: string | null | undefined) { this.#setStringAttribute("thumbnails", value); }

  get preload(): string { return this.getAttribute("preload") ?? "metadata"; }
  set preload(value: string | null | undefined) { this.#setStringAttribute("preload", value); }

  get crossOrigin(): string | null { return this.getAttribute("crossorigin"); }
  set crossOrigin(value: string | null | undefined) { this.#setStringAttribute("crossorigin", value); }

  get credentials(): PlayerCredentials | null {
    return this.getAttribute("credentials") === "include" ? "include" : null;
  }
  set credentials(value: PlayerCredentials | null | undefined) {
    this.#setStringAttribute("credentials", value);
  }

  get capRenditionToPlayerSize(): boolean {
    return this.getAttribute("cap-rendition-to-player-size") !== "false";
  }
  set capRenditionToPlayerSize(value: boolean) {
    if (value) this.removeAttribute("cap-rendition-to-player-size");
    else this.setAttribute("cap-rendition-to-player-size", "false");
  }

  get theme(): string { return resolvePlayerTheme(this.getAttribute("theme")); }
  set theme(value: string | null | undefined) { this.#setStringAttribute("theme", value); }

  get aspectRatio(): PlayerAspectRatio | null {
    const value = this.getAttribute("aspect-ratio");
    return value === "portrait" || value === "landscape" ? value : null;
  }
  set aspectRatio(value: PlayerAspectRatio | null | undefined) {
    this.#setStringAttribute("aspect-ratio", value);
  }

  get primaryColor(): string { return this.getAttribute("primary-color") ?? ""; }
  set primaryColor(value: string | null | undefined) { this.#setStringAttribute("primary-color", value); }

  get secondaryColor(): string { return this.getAttribute("secondary-color") ?? ""; }
  set secondaryColor(value: string | null | undefined) { this.#setStringAttribute("secondary-color", value); }

  get accentColor(): string { return this.getAttribute("accent-color") ?? ""; }
  set accentColor(value: string | null | undefined) { this.#setStringAttribute("accent-color", value); }

  /** A logo shown over the video. Only https and data:image URLs are shown. */
  get watermarkSrc(): string { return this.getAttribute("watermark-src") ?? ""; }
  set watermarkSrc(value: string | null | undefined) { this.#setStringAttribute("watermark-src", value); }

  /** The corner that holds the logo. Defaults to top-right. */
  get watermarkPosition(): WatermarkPosition {
    const value = this.getAttribute("watermark-position") as WatermarkPosition | null;
    return value && watermarkPositions.includes(value) ? value : defaultWatermarkPosition;
  }
  set watermarkPosition(value: WatermarkPosition | null | undefined) {
    this.#setStringAttribute("watermark-position", value);
  }

  /** The logo's distance from its corner, as a percentage of the player's smaller side, from 0 to 20. Defaults to 3. */
  get watermarkOffset(): number {
    const value = this.getAttribute("watermark-offset")?.trim();
    const offset = value ? Number(value) : Number.NaN;
    return Number.isFinite(offset) ? Math.min(Math.max(offset, 0), maxWatermarkOffset) : defaultWatermarkOffset;
  }
  set watermarkOffset(value: number | null | undefined) {
    this.#setStringAttribute("watermark-offset", value == null ? value : String(value));
  }

  /** The logo's size, as a percentage of its default size, from 1 to 300. Defaults to 100. */
  get watermarkSize(): number {
    const value = this.getAttribute("watermark-size")?.trim();
    const size = value ? Number(value) : Number.NaN;
    return Number.isFinite(size) ? Math.min(Math.max(size, minWatermarkSize), maxWatermarkSize) : defaultWatermarkSize;
  }
  set watermarkSize(value: number | null | undefined) {
    this.#setStringAttribute("watermark-size", value == null ? value : String(value));
  }

  /** The logo's opacity, from 0 to 1. Defaults to 1. */
  get watermarkOpacity(): number {
    const value = this.getAttribute("watermark-opacity")?.trim();
    const opacity = value ? Number(value) : Number.NaN;
    return Number.isFinite(opacity) ? Math.min(Math.max(opacity, 0), 1) : defaultWatermarkOpacity;
  }
  set watermarkOpacity(value: number | null | undefined) {
    this.#setStringAttribute("watermark-opacity", value == null ? value : String(value));
  }

  /** Hide the logo with the controls. By default it stays visible. */
  get watermarkAutohide(): boolean { return this.hasAttribute("watermark-autohide"); }
  set watermarkAutohide(value: boolean) { this.toggleAttribute("watermark-autohide", value); }

  /** A logo shown in the control bar. Only https and data:image URLs are shown. */
  get brandSrc(): string { return this.getAttribute("brand-src") ?? ""; }
  set brandSrc(value: string | null | undefined) { this.#setStringAttribute("brand-src", value); }

  /** The page the control-bar logo opens in a new tab. Only http and https links are used. */
  get brandHref(): string { return this.getAttribute("brand-href") ?? ""; }
  set brandHref(value: string | null | undefined) { this.#setStringAttribute("brand-href", value); }

  /** The control-bar logo's accessible name, such as your company name. */
  get brandLabel(): string { return this.getAttribute("brand-label") ?? ""; }
  set brandLabel(value: string | null | undefined) { this.#setStringAttribute("brand-label", value); }

  get autoplay(): boolean { return this.hasAttribute("autoplay"); }
  set autoplay(value: boolean) { this.toggleAttribute("autoplay", value); }

  get controls(): boolean { return this.hasAttribute("controls"); }
  set controls(value: boolean) { this.toggleAttribute("controls", value); }

  get loop(): boolean { return this.hasAttribute("loop"); }
  set loop(value: boolean) { this.toggleAttribute("loop", value); }

  get muted(): boolean { return this.hasAttribute("muted"); }
  set muted(value: boolean) { this.toggleAttribute("muted", value); }

  get autoSeekToLive(): boolean { return this.hasAttribute("autoseektolive"); }
  set autoSeekToLive(value: boolean) { this.toggleAttribute("autoseektolive", value); }

  get playsInline(): boolean { return this.hasAttribute("playsinline"); }
  set playsInline(value: boolean) { this.toggleAttribute("playsinline", value); }

  /** Send playback analytics to a Chunkify collector. Requires `analyticsIngestKey` and `analyticsVideoId`. */
  get analytics(): boolean { return this.hasAttribute("analytics"); }
  set analytics(value: boolean) { this.toggleAttribute("analytics", value); }

  /** The collector's public write-only ingest key. */
  get analyticsIngestKey(): string { return this.getAttribute("analytics-ingest-key") ?? ""; }
  set analyticsIngestKey(value: string | null | undefined) {
    this.#setStringAttribute("analytics-ingest-key", value);
  }

  /** Your video ID or Chunkify asset ID, sent as `video_id`. */
  get analyticsVideoId(): string { return this.getAttribute("analytics-video-id") ?? ""; }
  set analyticsVideoId(value: string | null | undefined) { this.#setStringAttribute("analytics-video-id", value); }

  /**
   * The analytics server's URL; `/v1/events` is added when it has no path. A URL with a path is used as
   * given. Empty means Chunkify's hosted collector, `defaultAnalyticsEndpoint`.
   */
  get analyticsEndpoint(): string { return this.getAttribute("analytics-endpoint") ?? ""; }
  set analyticsEndpoint(value: string | null | undefined) { this.#setStringAttribute("analytics-endpoint", value); }

  get analyticsVideoTitle(): string { return this.getAttribute("analytics-video-title") ?? ""; }
  set analyticsVideoTitle(value: string | null | undefined) {
    this.#setStringAttribute("analytics-video-title", value);
  }

  /** A pseudonymous ID of the signed-in user, never an email address. */
  get analyticsUserId(): string { return this.getAttribute("analytics-user-id") ?? ""; }
  set analyticsUserId(value: string | null | undefined) { this.#setStringAttribute("analytics-user-id", value); }

  get analyticsEnvironment(): string { return this.getAttribute("analytics-environment") ?? ""; }
  set analyticsEnvironment(value: string | null | undefined) {
    this.#setStringAttribute("analytics-environment", value);
  }

  /**
   * Custom dimensions, stored as `analytics-custom-<key>` attributes and sent as text on `view_started`.
   * At most 10 keys of 1 to 40 lowercase letters, digits or underscores. A change applies from the next video.
   */
  get analyticsCustom(): Record<string, string> { return readCustom(this); }
  set analyticsCustom(value: PlayerAnalyticsCustom | null | undefined) { writeCustom(this, value); }

  /** Keep the anonymous viewer ID in localStorage across page loads. Defaults to true. */
  get analyticsPersistViewerId(): boolean { return this.getAttribute("analytics-persist-viewer-id") !== "false"; }
  set analyticsPersistViewerId(value: boolean) {
    if (value) this.removeAttribute("analytics-persist-viewer-id");
    else this.setAttribute("analytics-persist-viewer-id", "false");
  }

  connectedCallback() {
    for (const name of [
      "src", "type", "poster", "preload", "crossOrigin", "credentials", "autoplay", "controls", "loop", "muted",
      "autoSeekToLive", "playsInline", "theme", "aspectRatio", "thumbnails", "primaryColor",
      "secondaryColor", "accentColor", "capRenditionToPlayerSize", "analytics", "analyticsIngestKey",
      "analyticsVideoId", "analyticsEndpoint", "analyticsVideoTitle", "analyticsUserId", "analyticsEnvironment",
      "analyticsPersistViewerId", "analyticsCustom", "watermarkSrc", "watermarkPosition", "watermarkOffset",
      "watermarkOpacity", "watermarkAutohide", "brandSrc", "brandHref", "brandLabel",
    ]) {
      if (!Object.prototype.hasOwnProperty.call(this, name)) continue;
      const value: unknown = Reflect.get(this, name);
      Reflect.deleteProperty(this, name);
      Reflect.set(this, name, value);
    }
    this.#trackObserver.observe(this, { attributes: true, childList: true, subtree: true });
    this.#visibilityDocument = this.ownerDocument;
    this.#visibilityDocument.addEventListener("visibilitychange", this.#onVisibilityChange);
    this.#syncMedia();
    this.#syncWatermark();
    this.#syncBrand();
    this.#analytics.schedule();
  }

  disconnectedCallback() {
    // End the view before the media is cleared, so clearing it is not recorded.
    this.#analytics.stop();
    this.#playbackGeneration++;
    this.#cancelBackgroundPlayback();
    this.#cancelSeekWatchdog();
    this.#visibilityDocument?.removeEventListener("visibilitychange", this.#onVisibilityChange);
    this.#visibilityDocument = null;
    this.#trackObserver.disconnect();
    this.#bindWatermarkController();
    this.#cancelPendingHlsSource();
    this.#detachHlsEvents();
    this.#clearMirroredTracks();
    this.#clearMedia(this.#media);
  }

  attributeChangedCallback(
    name: typeof playerAttributes[number] | AnalyticsAttribute | WatermarkAttribute | BrandAttribute,
    oldValue: string | null, value: string | null,
  ) {
    if (!this.isConnected || oldValue === value) return;
    if (isAnalyticsAttribute(name)) {
      this.#analytics.schedule();
      return;
    }
    if (isWatermarkAttribute(name)) {
      this.#syncWatermark();
      return;
    }
    if (isBrandAttribute(name)) {
      this.#syncBrand();
      return;
    }
    this.#syncMedia(name);
    if (name === "theme" || name === "controls") this.#bindWatermarkController();
    // A new video starts a new analytics session.
    if (name === "src") this.#analytics.schedule();
  }

  #setStringAttribute(name: string, value: string | null | undefined) {
    if (value == null) this.removeAttribute(name);
    else this.setAttribute(name, value);
  }

  #syncWatermark() {
    const source = imageSource(this.getAttribute("watermark-src"));
    this.#watermark.dataset.position = this.watermarkPosition;
    // Media Chrome fades slotted chrome with the controls unless it is marked noautohide.
    this.#watermarkLayer.toggleAttribute("noautohide", !this.watermarkAutohide);
    this.#watermarkLayer.style.setProperty("--chunkify-watermark-offset", `${this.watermarkOffset}cqmin`);
    this.#watermarkLayer.style.setProperty("--chunkify-watermark-scale", String(this.watermarkSize / 100));
    this.#watermarkLayer.style.setProperty("--chunkify-watermark-opacity", String(this.watermarkOpacity));
    if (!source) {
      this.#watermark.removeAttribute("src");
      this.#watermarkLayer.hidden = true;
    } else if (this.#watermark.getAttribute("src") !== source) {
      // Stay hidden until the image loads, so a missing logo never shows a broken image.
      this.#watermarkLayer.hidden = true;
      this.#watermark.setAttribute("src", source);
    }
    this.#bindWatermarkController();
  }

  #syncBrand() {
    const source = imageSource(this.getAttribute("brand-src"));
    const href = linkTarget(this.getAttribute("brand-href"));
    const label = this.brandLabel.trim();
    if (href) {
      this.#brand.href = href;
      this.#brand.target = "_blank";
      this.#brand.rel = "noopener noreferrer";
    } else {
      for (const attribute of ["href", "target", "rel"]) this.#brand.removeAttribute(attribute);
    }
    // A link needs a name; without one the logo is decorative.
    const name = label || (href ? new URL(href).hostname : "");
    if (name) this.#brand.setAttribute("aria-label", href ? `${name} (opens in a new tab)` : name);
    else this.#brand.removeAttribute("aria-label");
    if (name) this.#brand.title = name;
    else this.#brand.removeAttribute("title");
    this.#brand.toggleAttribute("aria-hidden", !name);
    if (!source) {
      this.#brandLogo.removeAttribute("src");
      this.#brand.hidden = true;
    } else if (this.#brandLogo.getAttribute("src") !== source) {
      this.#brand.hidden = true;
      this.#brandLogo.setAttribute("src", source);
    }
  }

  /** Follow the controller's control visibility only while a logo is shown. */
  #bindWatermarkController() {
    const controller = this.isConnected && !this.#watermarkLayer.hidden
      ? this.#theme.mediaController as HTMLElement | null
      : null;
    if (controller !== this.#watermarkController) {
      this.#watermarkControllerObserver.disconnect();
      this.#watermarkResizeObserver.disconnect();
      this.#watermarkController = controller;
      if (controller) {
        this.#watermarkControllerObserver.observe(controller, {
          attributes: true,
          attributeFilter: watermarkControllerAttributes,
        });
        this.#watermarkResizeObserver.observe(controller);
      }
    }
    this.#syncWatermarkClearance();
  }

  #syncWatermarkClearance() {
    const controller = this.#watermarkController;
    const layer = this.#watermarkLayer;
    // Matches Media Chrome's autohide: controls stay shown while paused, casting or using AirPlay.
    // A logo that hides with the controls fades out in place instead of moving.
    const visible = Boolean(controller) && this.controls && (this.watermarkAutohide
      || !controller!.hasAttribute("userinactive")
      || controller!.hasAttribute("mediapaused") || controller!.hasAttribute("mediaiscasting")
      || controller!.hasAttribute("mediaisairplaying"));
    layer.toggleAttribute("data-controls-visible", visible);
    if (!visible) return;
    const bounds = controller!.getBoundingClientRect();
    let top = 0;
    let bottom = 0;
    for (const element of controller!.children) {
      if (element.localName === "media-control-bar" || element.localName === "media-time-range") {
        const rect = element.getBoundingClientRect();
        if (rect.width && rect.height) bottom = Math.max(bottom, bounds.bottom - rect.top);
      } else if (element.getAttribute("slot") === "top-chrome") {
        for (const control of element.children) {
          const rect = control.getBoundingClientRect();
          if (rect.width && rect.height) top = Math.max(top, rect.bottom - bounds.top);
        }
      }
    }
    layer.style.setProperty("--chunkify-watermark-top-clearance", `${Math.round(top)}px`);
    layer.style.setProperty("--chunkify-watermark-bottom-clearance", `${Math.round(bottom)}px`);
  }

  #createMedia(tagName: "video" | "hls-video"): ChunkifyMediaElement {
    const media = document.createElement(tagName) as ChunkifyMediaElement;
    const pause = media.pause;
    media.pause = () => {
      // Controls and application calls must always override background recovery.
      if (media === this.#media) this.#cancelBackgroundPlayback();
      pause.call(media);
    };
    media.setAttribute("part", "media");
    media.setAttribute("slot", "media");
    media.setAttribute("aria-label", "Video player");
    for (const event of mediaEvents) media.addEventListener(event, this.#forwardMediaEvent);
    return media;
  }

  #cancelBackgroundPlayback() {
    this.#backgroundPlayback = false;
    this.#backgroundResumePosition = null;
    this.#backgroundResumeAttempt++;
  }

  #resumeBackgroundPlayback(media: ChunkifyMediaElement) {
    if (!this.#backgroundPlayback || !this.isConnected
      || !this.ownerDocument.hidden || !media.paused || media.ended || media.error) return;
    // Browsers can pause again well after hiding the tab. Require playback
    // progress between attempts to avoid a loop if playback stays suspended.
    if (this.#backgroundResumePosition !== null
      && media.currentTime === this.#backgroundResumePosition) {
      this.#cancelBackgroundPlayback();
      return;
    }
    this.#backgroundResumePosition = media.currentTime;
    const attempt = ++this.#backgroundResumeAttempt;
    void media.play().catch(() => {
      if (this.#backgroundResumeAttempt === attempt) this.#cancelBackgroundPlayback();
    });
  }

  #clearMedia(media: ChunkifyMediaElement) {
    media.pause();
    media.removeAttribute("src");
    media.load();
  }

  #cancelPendingHlsSource() {
    if (this.#pendingHlsSource === undefined) return;
    clearTimeout(this.#pendingHlsSource);
    this.#pendingHlsSource = undefined;
  }

  #detachHlsEvents() {
    this.#hlsCleanup?.();
    this.#hlsCleanup = null;
  }

  #engineFor(media: ChunkifyMediaElement): PlaybackEngine {
    const hlsMedia = media as ChunkifyMediaElement & Pick<HlsVideoElement, "api">;
    return media.localName === "hls-video" && hlsMedia.api ? "hlsjs" : "native";
  }

  #configureHlsPlayback(media: ChunkifyMediaElement) {
    if (media.localName !== "hls-video") return;
    const hlsMedia = media as ChunkifyMediaElement & Pick<HlsVideoElement, "config" | "api">;
    const credentials = this.credentials === "include"
      ? { xhrSetup: (xhr: XMLHttpRequest) => { xhr.withCredentials = true; } }
      : {};
    hlsMedia.config = {
      capLevelToPlayerSize: this.capRenditionToPlayerSize,
      startPosition: this.autoSeekToLive ? -1 : 0,
      ...credentials,
    };
    if (hlsMedia.api) hlsMedia.api.capLevelToPlayerSize = this.capRenditionToPlayerSize;
  }

  // Viewers can use the timeline before anything has loaded, for example with preload="none".
  // Load enough to show the frame they chose, and let Play continue from it. Only the controls
  // send this request, so a page that sets currentTime itself still loads nothing before Play.
  #onSeekRequest = (event: Event) => {
    const media = this.#media;
    this.#earlySeekRatio = null;
    this.#earlySeekPosition = null;
    if (!this.src || this.#failedMedia === media) return;
    const position = (event as CustomEvent<number>).detail;
    const { range } = event.composedPath()[0] as EventTarget & { range?: HTMLInputElement };
    // The timeline asks for 0 until a media event has told it the duration. Keep the chosen point instead.
    if (position === 0 && range?.valueAsNumber) this.#earlySeekRatio = range.valueAsNumber;
    else if (media.buffered.length) return;
    if (this.#engineFor(media) === "native" && media.preload === "none") media.preload = "metadata";
    if (this.#earlySeekRatio === null) this.#loadHlsFrom(media, position);
    else this.#applyEarlySeekRatio(media);
  };

  #applyEarlySeekRatio(media: ChunkifyMediaElement, playlistEnd?: number) {
    if (this.#earlySeekRatio === null) return;
    const end = playlistEnd ?? this.#timelineEnd(media);
    if (!end) return;
    const position = this.#earlySeekRatio * end;
    this.#earlySeekRatio = null;
    if (this.#engineFor(media) === "native" || media.readyState !== HTMLMediaElement.HAVE_NOTHING) {
      media.currentTime = position;
    }
    if (!media.buffered.length) this.#loadHlsFrom(media, position);
  }

  #timelineEnd({ duration, seekable }: ChunkifyMediaElement) {
    // A growing playlist has an infinite duration, but its seekable range is known.
    if (Number.isFinite(duration)) return duration;
    return seekable.length ? seekable.end(seekable.length - 1) : 0;
  }

  // Before media has loaded, WebKit does not keep a currentTime set during hls.js playback, so
  // hls.js starts at the position instead. Restarting a load that has no media yet stalls hls.js,
  // so a later choice waits for the first one to load.
  #loadHlsFrom(media: ChunkifyMediaElement, position: number) {
    const hls = (media as ChunkifyMediaElement & Pick<HlsVideoElement, "api">).api;
    if (!hls) return;
    if (hls.loadingEnabled) this.#earlySeekPosition = position;
    else hls.startLoad(position);
  }

  #hasDataAhead(media: ChunkifyMediaElement) {
    if (media.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return false;
    const position = media.currentTime;
    const { buffered } = media;
    for (let index = 0; index < buffered.length; index++) {
      if (buffered.start(index) <= position && position + 0.1 < buffered.end(index)) return true;
    }
    return false;
  }

  // hls.js only nudges a stalled playhead across buffer holes. WebKit can also stop advancing
  // inside a buffered range after an early seek (for example hls.js skipping a small gap at the
  // start), while it reports playing with enough data. Seeking to the same position restarts it.
  #restartStalledPlayback(media: ChunkifyMediaElement) {
    if (media.paused || media.seeking || !this.#hasDataAhead(media)) return;
    media.currentTime = media.currentTime;
  }

  // The same early seek can also never complete in Linux WebKit: it stays seeking with its target
  // buffered, and hls.js waits for it. Issuing the seek again completes it.
  #watchSeek(media: ChunkifyMediaElement) {
    clearTimeout(this.#seekWatchdog);
    if (this.#engineFor(media) !== "hlsjs") return;
    this.#seekWatchdog = setTimeout(() => {
      this.#seekWatchdog = undefined;
      if (this.#media !== media || !media.seeking || this.#seekRetries >= 3 || !this.#hasDataAhead(media)) return;
      this.#seekRetries++;
      media.currentTime = media.currentTime;
    }, 1000);
  }

  #cancelSeekWatchdog() {
    clearTimeout(this.#seekWatchdog);
    this.#seekWatchdog = undefined;
    this.#seekRetries = 0;
  }

  // Media Chrome reads an infinite live window as a stream that stays seekable from its start.
  // Themes use it to keep the timeline while an on-demand video is still being prepared.
  #setTargetLiveWindow(media: ChunkifyMediaElement, value: number) {
    const liveMedia = media as ChunkifyMediaElement & { targetLiveWindow?: number };
    if (liveMedia.targetLiveWindow === value) return;
    liveMedia.targetLiveWindow = value;
    media.dispatchEvent(new Event("targetlivewindowchange"));
  }

  #attachHlsEvents(media: ChunkifyMediaElement) {
    const generation = this.#playbackGeneration;
    queueMicrotask(() => {
      if (!this.isConnected || this.#playbackGeneration !== generation
        || this.#media !== media || media.localName !== "hls-video") return;
      const hlsMedia = media as ChunkifyMediaElement & Pick<HlsVideoElement, "api"> & {
        videoRenditions?: EventTarget & { selectedIndex?: number };
      };
      const hls = hlsMedia.api;
      if (!hls) {
        // Native HLS does not expose the playlist type, so keep the timeline available.
        this.#setTargetLiveWindow(media, Infinity);
        return;
      }
      this.#detachHlsEvents();
      const onLevelLoaded = (_event: string, data: { details: { type: string | null; edge: number } }) => {
        if (this.#playbackGeneration !== generation || this.#media !== media) return;
        // EVENT playlists only grow. Other live playlists drop their oldest segments.
        this.#setTargetLiveWindow(media, data.details.type === "EVENT" ? Infinity : 0);
        this.#applyEarlySeekRatio(media, data.details.edge);
      };
      // hls.js has made its own start seek by the time this runs.
      const onFragmentBuffered = () => {
        if (this.#playbackGeneration !== generation || this.#media !== media
          || this.#earlySeekPosition === null || !media.buffered.length) return;
        const position = this.#earlySeekPosition;
        this.#earlySeekPosition = null;
        if (media.currentTime !== position) media.currentTime = position;
      };
      const onError = (_event: string, data: { fatal: boolean; type: string; details: string }) => {
        if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
          if (this.#playbackGeneration === generation && this.#media === media) this.#restartStalledPlayback(media);
          return;
        }
        if (!data.fatal || this.#playbackGeneration !== generation
          || this.#media !== media || this.#failedMedia === media) return;
        const code: PlaybackErrorCode = data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR
          ? "unsupported-source"
          : data.type === Hls.ErrorTypes.NETWORK_ERROR
            ? "network-error"
            : data.type === Hls.ErrorTypes.MEDIA_ERROR ? "decode-error" : "playback-failed";
        globalThis.setTimeout(() => {
          if (this.isConnected && this.#playbackGeneration === generation
            && this.#media === media && this.#failedMedia !== media) this.#fail(code, "hlsjs");
        }, 0);
      };
      const renditions = hlsMedia.videoRenditions;
      const onRenditionChange = () => {
        if (this.#playbackGeneration !== generation || this.#media !== media || hlsMedia.api !== hls) return;
        const index = renditions?.selectedIndex;
        // hls-video-element skips nextLevel assignments when the buffered level matches.
        // An explicit choice must still update the requested level, including Auto (-1).
        if (typeof index === "number" && hls.manualLevel !== index) hls.nextLevel = index;
      };
      // With preload="none", hls-video-element starts loading on the first Play by
      // calling startLoad() without a position. hls.js then already knows the
      // playlist and starts a live or growing EVENT playlist at the live edge,
      // ignoring the configured startPosition. Start that first load where the
      // viewer is instead: the beginning, unless they chose a time. A time chosen
      // before Play loads only its frame, with the limits hls-video-element uses
      // for preload="metadata", and Play then continues that load.
      const startLoad = hls.startLoad;
      const loadsOnPlay = media.preload === "none";
      const { maxBufferLength, maxBufferSize } = hls.config;
      const startFirstLoad: typeof startLoad = (startPosition = -1, skipSeekToStartPosition) => {
        if (loadsOnPlay && media.paused && startPosition !== -1) {
          Object.assign(hls.config, { maxBufferLength: 1, maxBufferSize: 1 });
          startLoad.call(hls, startPosition, skipSeekToStartPosition);
          return;
        }
        restoreStartLoad();
        if (hls.loadingEnabled) return;
        startLoad.call(hls, startPosition === -1 && !this.autoSeekToLive ? media.currentTime : startPosition,
          skipSeekToStartPosition);
      };
      const restoreStartLoad = () => {
        if (hls.startLoad !== startFirstLoad) return;
        hls.startLoad = startLoad;
        // hls-video-element manages these limits itself for the other preload values.
        if (loadsOnPlay) Object.assign(hls.config, { maxBufferLength, maxBufferSize });
      };
      if (!hls.loadingEnabled) hls.startLoad = startFirstLoad;
      hls.on(Hls.Events.ERROR, onError);
      hls.on(Hls.Events.LEVEL_LOADED, onLevelLoaded);
      hls.on(Hls.Events.FRAG_BUFFERED, onFragmentBuffered);
      renditions?.addEventListener("change", onRenditionChange);
      this.#hlsCleanup = () => {
        restoreStartLoad();
        hls.off(Hls.Events.ERROR, onError);
        hls.off(Hls.Events.LEVEL_LOADED, onLevelLoaded);
        hls.off(Hls.Events.FRAG_BUFFERED, onFragmentBuffered);
        renditions?.removeEventListener("change", onRenditionChange);
      };
    });
  }

  #fail(code: PlaybackErrorCode, engine: PlaybackEngine | null) {
    const media = this.#media;
    if (this.#failedMedia === media) return;
    this.#failedMedia = media;
    this.#cancelPendingHlsSource();
    this.#detachHlsEvents();
    this.#clearMedia(media);
    const detail: PlaybackErrorDetail = { code, message: errorMessages[code], engine };
    this.dispatchEvent(new CustomEvent<PlaybackErrorDetail>("playback-error", { detail }));
  }

  #clearMirroredTracks() {
    for (const track of this.#mirroredTracks.values()) track.remove();
    this.#mirroredTracks.clear();
    this.#thumbnailTrack.remove();
  }

  #removeHlsNativeTrackAttribute(track: HTMLTrackElement, attribute: string) {
    // custom-media-element converts removed child attributes to empty attributes;
    // correct its native clone after its observer has finished without replacing the track.
    globalThis.setTimeout(() => {
      if (track.hasAttribute(attribute) || this.#media.localName !== "hls-video") return;
      const mirroredTrack = this.#mirroredTracks.get(track);
      if (!mirroredTrack) return;
      const trackIndex = Array.from(this.#media.children)
        .filter((child): child is HTMLTrackElement => child instanceof HTMLTrackElement)
        .indexOf(mirroredTrack);
      const nativeMedia = (this.#media as ChunkifyMediaElement & { nativeEl?: HTMLVideoElement }).nativeEl;
      const nativeTrack = Array.from(nativeMedia?.children ?? [])
        .filter((child): child is HTMLTrackElement => child instanceof HTMLTrackElement)[trackIndex];
      nativeTrack?.removeAttribute(attribute);
    }, 0);
  }

  #syncTrackAttributes(track: HTMLTrackElement, mirroredTrack: HTMLTrackElement) {
    for (const attribute of Array.from(mirroredTrack.attributes)) {
      if (attribute.name === "slot" || !track.hasAttribute(attribute.name)) {
        mirroredTrack.removeAttribute(attribute.name);
      }
    }
    for (const attribute of Array.from(track.attributes)) {
      if (attribute.name !== "slot" && mirroredTrack.getAttribute(attribute.name) !== attribute.value) {
        mirroredTrack.setAttribute(attribute.name, attribute.value);
      }
    }
  }

  #syncTracks() {
    if (!this.isConnected || !this.src) {
      this.#clearMirroredTracks();
      return;
    }

    const tracks = Array.from(this.children)
      .filter((child): child is HTMLTrackElement => child instanceof HTMLTrackElement);
    const currentTracks = new Set(tracks);
    for (const [track, mirroredTrack] of this.#mirroredTracks) {
      if (!currentTracks.has(track) || mirroredTrack.parentElement !== this.#media) {
        mirroredTrack.remove();
        this.#mirroredTracks.delete(track);
      }
    }

    const mirroredTracks = tracks.map((track) => {
      let mirroredTrack = this.#mirroredTracks.get(track);
      if (!mirroredTrack) {
        mirroredTrack = document.createElement("track");
        this.#mirroredTracks.set(track, mirroredTrack);
      }
      this.#syncTrackAttributes(track, mirroredTrack);
      return mirroredTrack;
    });
    const hasExplicitThumbnails = tracks.some((track) =>
      track.kind === "metadata" && track.label === "thumbnails");
    if (this.thumbnails && !hasExplicitThumbnails) {
      this.#thumbnailTrack.default = true;
      this.#thumbnailTrack.kind = "metadata";
      this.#thumbnailTrack.label = "thumbnails";
      this.#thumbnailTrack.setAttribute("src", this.thumbnails);
      mirroredTracks.push(this.#thumbnailTrack);
    } else {
      this.#thumbnailTrack.remove();
    }
    const activeTracks = Array.from(this.#media.children)
      .filter((child): child is HTMLTrackElement => child instanceof HTMLTrackElement);
    if (activeTracks.some((track, index) => track !== mirroredTracks[index])
      || activeTracks.length !== mirroredTracks.length) {
      this.#media.append(...mirroredTracks);
    }
  }

  #syncMediaAttribute(attribute: typeof mediaAttributes[number]) {
    const value = attribute === "crossorigin" && this.credentials === "include"
      ? "use-credentials"
      : this.getAttribute(attribute);
    const currentValue = this.#media.getAttribute(attribute);

    if (attribute === "src" && this.#media.localName === "hls-video") {
      this.#cancelPendingHlsSource();
      if (currentValue !== null) this.#media.removeAttribute("src");
      if (value === null) return;
      const media = this.#media;
      this.#pendingHlsSource = window.setTimeout(() => {
        this.#pendingHlsSource = undefined;
        if (this.isConnected && this.#media === media && this.src === value) {
          media.setAttribute("src", value);
          this.#attachHlsEvents(media);
        }
      });
      return;
    }

    if (value === null) {
      if (currentValue === null) return;
      if (attribute === "src") this.#clearMedia(this.#media);
      else {
        this.#media.removeAttribute(attribute);
        if (attribute === "muted") this.#media.muted = false;
      }
      return;
    }
    if (currentValue !== value) this.#media.setAttribute(attribute, value);
    if (attribute === "muted") this.#media.muted = this.muted;
  }

  #syncThemeSelection() {
    const themeName = this.theme;
    const noAutoSeekToLive = !this.autoSeekToLive;
    if (themeName === this.#themeName
      && this.#theme.hasAttribute("noautoseektolive") === noAutoSeekToLive) return;
    const theme = createPlayerTheme(themeName, noAutoSeekToLive);
    this.#theme.replaceWith(theme);
    theme.append(this.#media, this.#watermarkLayer, this.#brand);
    this.#theme = theme;
    this.#themeName = themeName;
  }

  #syncMedia(changedAttribute?: typeof playerAttributes[number]) {
    if (changedAttribute === undefined || changedAttribute === "src" || changedAttribute === "credentials") {
      this.#playbackGeneration++;
      this.#failedMedia = null;
    }
    if (changedAttribute === undefined || changedAttribute === "src"
      || changedAttribute === "type" || changedAttribute === "credentials") {
      this.#cancelBackgroundPlayback();
    }
    if (this.hasAttribute("credentials") && this.credentials === null) {
      this.#fail("invalid-credentials", null);
      return;
    }

    if (changedAttribute === undefined || changedAttribute === "theme") {
      this.#syncThemeSelection();
    }

    const isHls = isHlsSource(this.src, this.getAttribute("type"));
    const tagName = isHls ? "hls-video" : "video";
    if (changedAttribute === undefined || changedAttribute === "src"
      || changedAttribute === "type" || changedAttribute === "credentials") {
      this.#firstHlsPlayPending = isHls;
      this.#soughtBeforeFirstHlsPlay = false;
      this.#earlySeekRatio = null;
      this.#earlySeekPosition = null;
      // An early seek can have raised preload="none" for the previous source.
      if (this.#media.preload !== this.preload) this.#media.preload = this.preload as ChunkifyMediaElement["preload"];
    }
    let previous: ChunkifyMediaElement | null = null;
    if (this.#media.localName !== tagName || changedAttribute === "credentials") {
      this.#cancelPendingHlsSource();
      this.#detachHlsEvents();
      for (const event of mediaEvents) this.#media.removeEventListener(event, this.#forwardMediaEvent);
      previous = this.#media;
      // Pause now; the resource is released after mediachange so listeners can still read its position.
      previous.pause();
      this.#media = this.#createMedia(tagName);
      previous.replaceWith(this.#media);
    }
    const replaced = previous !== null;

    this.#configureHlsPlayback(this.#media);

    if (replaced || changedAttribute === undefined) {
      for (const attribute of mediaAttributes) this.#syncMediaAttribute(attribute);
      this.#media.muted = this.muted;
    } else if (isMediaAttribute(changedAttribute)) {
      this.#syncMediaAttribute(changedAttribute);
    }
    if (!this.hasAttribute("preload")) this.#media.preload = "metadata";
    if (replaced || changedAttribute === undefined || changedAttribute === "theme"
      || isThemeAttribute(changedAttribute)) {
      syncPlayerTheme(this.#theme, this.controls, !this.autoSeekToLive, {
        primary: this.getAttribute("primary-color"),
        secondary: this.getAttribute("secondary-color"),
        accent: this.getAttribute("accent-color"),
      });
    }
    if (replaced || changedAttribute === undefined || changedAttribute === "src"
      || changedAttribute === "thumbnails") this.#syncTracks();
    if (previous) {
      this.dispatchEvent(new Event("mediachange"));
      this.#clearMedia(previous);
    }
  }
}

if (!customElements.get("chunkify-player")) {
  customElements.define("chunkify-player", ChunkifyPlayer);
}

declare global {
  interface HTMLElementTagNameMap {
    "chunkify-player": ChunkifyPlayer;
  }
}
