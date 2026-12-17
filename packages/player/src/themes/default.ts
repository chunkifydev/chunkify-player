// Flat controls on a bottom gradient: a full-width progress bar above one row of buttons.
// The settings menu markup and layout are shared with the classic theme.
export const defaultThemeMarkup = String.raw`
<style>
  :host {
    display: block;
    width: 100%;
    --media-primary-color: rgb(231 233 234);
    --media-secondary-color: transparent;
    --media-text-color: var(--media-primary-color);
    --media-icon-color: var(--media-primary-color);
    --media-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    --media-control-background: transparent;
    --media-control-hover-background: rgb(255 255 255 / 0.1);
    --media-tooltip-display: none;
  }

  media-controller {
    /*
     * Clip without being scrollable: focusing a menu item next to a sub-pixel
     * overflow would otherwise scroll the whole player by a pixel.
     */
    overflow: clip;
  }

  .player-gradient-bottom {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 96px;
    pointer-events: none;
    background: linear-gradient(transparent, rgb(0 0 0 / 0.77));
  }

  /* Progress bar: 2px at rest, 4px with a 16px thumb while hovered or focused. */
  media-time-range {
    align-self: stretch;
    width: 100%;
    height: 16px;
    padding: 0;
    background: transparent;
    --media-range-padding: 0;
    --media-range-track-height: 4px;
    --media-range-track-border-radius: 8px;
    --media-range-track-background: rgb(255 255 255 / 0.33);
    --media-range-bar-color: var(--media-accent-color, white);
    --media-time-buffered-color: rgb(255 255 255 / 0.2);
    --media-range-thumb-width: 16px;
    --media-range-thumb-height: 16px;
    --media-range-thumb-border-radius: 9999px;
    --media-range-thumb-background: var(--media-accent-color, white);
    --media-range-thumb-transform: scale(0);
    --media-range-thumb-transition: transform 0.15s ease;
    --media-preview-time-text-shadow: 0 0 4px rgb(0 0 0 / 0.6);
  }

  media-time-range::part(track) {
    transform: scaleY(0.5);
    transition: transform 0.15s ease;
  }

  media-time-range:hover,
  media-time-range:focus-within {
    --media-range-thumb-transform: scale(1);
  }

  media-time-range:hover::part(track),
  media-time-range:focus-within::part(track) {
    transform: none;
  }

  @media (hover: none) {
    media-time-range {
      --media-range-thumb-transform: scale(0.75);
    }

    media-time-range::part(track) {
      transform: none;
    }
  }

  media-control-bar {
    position: relative;
    align-self: stretch;
    align-items: center;
    gap: 2px;
    height: 40px;
    margin-bottom: 2px;
    padding: 0 8px;
  }

  .spacer {
    flex: 1 1 auto;
  }

  .control-button {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 36px;
    height: 36px;
    padding: 0;
    border-radius: 9999px;
    background: var(--media-secondary-color, transparent);
    color: var(--media-icon-color);
    transition: background-color 0.15s ease;
    --media-button-icon-width: 24px;
    --media-button-icon-height: 24px;
  }

  .control-button:hover {
    background: var(--media-control-hover-background);
  }

  .control-button svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .control-button svg .fill {
    fill: currentColor;
    stroke: none;
  }

  .control-button svg .tint {
    fill: currentColor;
    fill-opacity: 0.3;
  }

  media-play-button.control-button { display: var(--play-button, inline-flex); }
  media-mute-button.control-button { display: var(--mute-button, inline-flex); }
  media-captions-menu-button.control-button { display: var(--captions-button, inline-flex); }
  media-pip-button.control-button { display: var(--pip-button, inline-flex); }
  media-fullscreen-button.control-button { display: var(--fullscreen-button, inline-flex); }
  media-airplay-button.control-button { display: var(--airplay-button, inline-flex); }
  media-cast-button.control-button { display: var(--cast-button, inline-flex); }

  media-settings-menu-button.control-button {
    display: var(--settings-button, var(--playback-rate-button, inline-flex));
    touch-action: manipulation;
    user-select: none;
  }

  media-time-display {
    flex: none;
    padding: 0 8px;
    background: transparent;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
    --media-control-hover-background: transparent;
  }

  media-time-display, media-preview-time-display {
    font-family: var(--media-font-family);
  }

  /* The volume slider opens to the left of the mute button on hover or focus. */
  .volume {
    display: flex;
    flex-direction: row-reverse;
    align-items: center;
  }

  .volume-range-wrapper {
    display: flex;
    align-items: center;
    width: 0;
    height: 36px;
    overflow: hidden;
    transition: width 0.15s ease;
  }

  .volume:hover .volume-range-wrapper,
  .volume:focus-within .volume-range-wrapper {
    width: 72px;
  }

  media-volume-range {
    flex: none;
    width: 72px;
    height: 36px;
    background: transparent;
    --media-range-padding: 6px;
    --media-range-track-height: 3px;
    --media-range-track-border-radius: 8px;
    --media-range-track-background: rgb(255 255 255 / 0.33);
    --media-range-bar-color: var(--media-accent-color, white);
    --media-range-thumb-width: 12px;
    --media-range-thumb-height: 12px;
    --media-range-thumb-background: var(--media-accent-color, white);
  }

  /* A small, discreet play button in the middle before the first play, and while paused on touch screens. */
  div[slot="centered-chrome"] media-play-button {
    display: var(--play-button, inline-flex);
    align-items: center;
    justify-content: center;
    width: 56px;
    height: 56px;
    padding: 0;
    border-radius: 9999px;
    background: rgb(0 0 0 / 0.5);
    color: white;
    transition: background-color 0.15s ease, transform 0.15s ease;
    --media-button-icon-width: 28px;
    --media-button-icon-height: 28px;
  }

  div[slot="centered-chrome"] media-play-button:hover {
    background: rgb(0 0 0 / 0.7);
    transform: scale(1.08);
  }

  div[slot="centered-chrome"] media-play-button svg {
    width: 28px;
    height: 28px;
    margin: 0;
    fill: currentColor;
  }

  media-controller[mediahasplayed] div[slot="centered-chrome"] {
    display: none;
  }

  /* The row's play button is a small corner target on touch screens, so paused videos keep the middle one. */
  @media (hover: none) {
    media-controller[mediahasplayed][mediapaused] div[slot="centered-chrome"] {
      display: block;
    }
  }

  /* Live streams that drop old segments have no lasting timeline to show. Growing playlists do. */
  media-controller[mediastreamtype="live"]:not([mediatargetlivewindow="Infinity"]) media-time-range {
    visibility: hidden;
  }

  media-controller[mediastreamtype="live"]:not([mediatargetlivewindow="Infinity"]) media-time-display {
    display: none;
  }

  media-controller > media-captions-menu,
  chunkify-settings-menu {
    --media-menu-background: rgb(20 20 30 / 0.95);
    --media-menu-border-radius: 12px;
  }

  media-controller > media-captions-menu {
    position: absolute;
    bottom: 48px;
    right: 12px;
    z-index: 2;
    --media-menu-max-height: calc(100% - 60px);
  }

  /*
   * Stacks the settings menu on a spacer that ends 4px above the gear. When the
   * player is too short, the spacer shrinks first so the menu slides down over
   * the controls instead of leaving the player or shrinking.
   */
  .settings-menu-layer {
    position: absolute;
    top: 12px;
    bottom: 12px;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: flex-end;
    pointer-events: none;
    /* 2px bar margin + 2px button inset + 36px gear + 4px gap, minus the 12px layer inset. */
    --settings-menu-gear-offset: 32px;
  }

  .settings-menu-layer::after {
    content: "";
    flex: 0 1 var(--settings-menu-gear-offset);
  }

  chunkify-settings-menu {
    /* Laid out by the layer; Media Chrome's anchor still supplies the horizontal offset. */
    position: relative;
    top: auto;
    bottom: auto;
    flex: none;
    z-index: 2;
    width: min(300px, calc(100% - 24px));
    /* Keep Media Chrome's submenu minimum width within the responsive width. */
    min-width: 0 !important;
    border-radius: 12px;
    /* Clip like Media Chrome's overflow: hidden, but never scroll when focus lands on a sub-pixel overflow. */
    overflow: clip;
    --media-settings-menu-min-width: 0;
    --media-icon-color: var(--media-text-color, white);
    --media-menu-max-height: calc(var(--settings-menu-bounds-height, 100%) - 24px);
  }

  chunkify-settings-menu:not([hidden]) {
    pointer-events: auto;
  }

  chunkify-settings-menu [slot="submenu"] {
    min-height: 0;
    --media-menu-max-height: inherit;
  }

  media-settings-menu-item > [slot="description"] {
    margin-left: 16px;
    font-variant-numeric: tabular-nums;
    opacity: .7;
  }

  media-settings-menu-item > svg[slot="prefix"] {
    width: 20px;
    height: 20px;
    margin-right: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  media-settings-menu-item:has(chunkify-rendition-menu[mediarenditionunavailable]),
  media-settings-menu-item:has(media-captions-menu:not([mediasubtitleslist])) {
    display: none;
  }

  /* Narrow players keep one row and drop the time and secondary buttons first. */
  media-controller:not([breakpointsm]) media-time-display,
  media-controller:not([breakpointsm]) media-pip-button,
  media-controller:not([breakpointsm]) media-airplay-button,
  media-controller:not([breakpointsm]) media-cast-button {
    display: none;
  }

  media-controller:not([breakpointsm]) media-control-bar {
    padding: 0 4px;
  }

  /* Subtitles stay reachable from the settings menu on very small embeds. */
  media-controller:not([breakpointxxs]) media-captions-menu-button {
    display: none;
  }

  media-captions-menu-button:not([mediasubtitleslist]),
  media-airplay-button[mediaairplayunavailable],
  media-fullscreen-button[mediafullscreenunavailable],
  media-cast-button[mediacastunavailable],
  media-pip-button[mediapipunavailable] {
    display: none !important;
  }

  :host(:not([controls])) media-control-bar,
  :host(:not([controls])) media-time-range,
  :host(:not([controls])) [slot="centered-chrome"],
  :host(:not([controls])) .player-gradient-bottom {
    display: none;
  }

  :host(:not([controls])) chunkify-settings-menu {
    --media-menu-display: none;
  }
</style>

<media-controller
  breakpoints="xxs:240 xs:360 sm:600 md:760 lg:960 xl:1100"
  defaultsubtitles="{{defaultsubtitles}}"
  defaultduration="{{defaultduration}}"
  gesturesdisabled="{{disabled}}"
  hotkeys="{{hotkeys}}"
  nohotkeys="{{nohotkeys}}"
  defaultstreamtype="on-demand"
>
  <slot name="media" slot="media"></slot>
  <slot name="poster" slot="poster"></slot>
  <media-error-dialog slot="dialog"></media-error-dialog>
  <div class="player-gradient-bottom"></div>
  <div slot="centered-chrome">
    <media-play-button>
      <svg slot="play" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 5.6v12.8a1 1 0 0 0 1.5.86l10.7-6.4a1 1 0 0 0 0-1.72L8.1 4.74A1 1 0 0 0 6.6 5.6Z"/></svg>
      <svg slot="pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
    </media-play-button>
  </div>
  <media-time-range>
    <media-preview-thumbnail slot="preview"></media-preview-thumbnail>
    <media-preview-time-display slot="preview"></media-preview-time-display>
  </media-time-range>
  <media-control-bar>
    <media-play-button class="control-button">
      <svg slot="play" viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M6.6 5.6v12.8a1 1 0 0 0 1.5.86l10.7-6.4a1 1 0 0 0 0-1.72L8.1 4.74A1 1 0 0 0 6.6 5.6Z"/></svg>
      <svg slot="pause" viewBox="0 0 24 24" aria-hidden="true"><rect class="fill" x="6" y="5" width="4" height="14" rx="1"/><rect class="fill" x="14" y="5" width="4" height="14" rx="1"/></svg>
    </media-play-button>
    <media-time-display showduration></media-time-display>
    <span class="spacer"></span>
    <media-captions-menu-button class="control-button" invoketarget="captions-menu">
      <svg slot="off" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10.5 10.3a2 2 0 1 0 0 3.4M16.5 10.3a2 2 0 1 0 0 3.4"/></svg>
      <svg slot="on" viewBox="0 0 24 24" aria-hidden="true"><rect class="tint" x="3" y="5" width="18" height="14" rx="3"/><path d="M10.5 10.3a2 2 0 1 0 0 3.4M16.5 10.3a2 2 0 1 0 0 3.4"/></svg>
    </media-captions-menu-button>
    <div class="volume">
      <media-mute-button class="control-button">
        <svg slot="off" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3l5-4v13l-5-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/><path d="m16 9.5 5 5m0-5-5 5"/></svg>
        <svg slot="low" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3l5-4v13l-5-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/></svg>
        <svg slot="medium" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3l5-4v13l-5-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/></svg>
        <svg slot="high" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3l5-4v13l-5-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/></svg>
      </media-mute-button>
      <div class="volume-range-wrapper">
        <media-volume-range></media-volume-range>
      </div>
    </div>
    <media-settings-menu-button class="control-button" invoketarget="settings-menu">
      <svg slot="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m19.14 12.94.04-.94-.04-.94 2.03-1.58a.49.49 0 0 0 .12-.64l-1.92-3.32a.49.49 0 0 0-.61-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.42h-3.82a.48.48 0 0 0-.48.42l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.49.49 0 0 0-.61.22L2.71 8.84a.49.49 0 0 0 .12.64l2.03 1.58-.04.94.04.94-2.03 1.58a.49.49 0 0 0-.12.64l1.92 3.32c.12.22.38.31.61.22l2.39-.96c.49.38 1.03.7 1.62.94l.36 2.54c.04.24.24.42.48.42h3.82c.24 0 .44-.18.48-.42l.36-2.54a7.1 7.1 0 0 0 1.62-.94l2.39.96c.23.09.49 0 .61-.22l1.92-3.32a.49.49 0 0 0-.12-.64l-2.03-1.58Z"/><circle cx="12" cy="12" r="3"/></svg>
    </media-settings-menu-button>
    <media-airplay-button class="control-button">
      <svg slot="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="m12 14.5 4.5 5.5h-9Z"/></svg>
    </media-airplay-button>
    <media-cast-button class="control-button">
      <svg slot="enter" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M3 12a8 8 0 0 1 8 8M3 16a4 4 0 0 1 4 4"/><path class="fill" d="M3 19a1 1 0 1 1 1 1H3Z"/></svg>
      <svg slot="exit" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M3 12a8 8 0 0 1 8 8M3 16a4 4 0 0 1 4 4"/><path class="tint" d="M7 8h10v8h-3.5"/><path class="fill" d="M3 19a1 1 0 1 1 1 1H3Z"/></svg>
    </media-cast-button>
    <media-pip-button class="control-button">
      <svg slot="enter" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><rect class="fill" x="12" y="11.5" width="6" height="4.5" rx="1"/></svg>
      <svg slot="exit" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><rect class="fill" x="6" y="8" width="6" height="4.5" rx="1"/></svg>
    </media-pip-button>
    <media-fullscreen-button class="control-button">
      <svg slot="enter" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4"/></svg>
      <svg slot="exit" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4v4H4M20 8h-4V4M16 20v-4h4M4 16h4v4"/></svg>
    </media-fullscreen-button>
  </media-control-bar>
  <media-captions-menu id="captions-menu" hidden></media-captions-menu>
  <div class="settings-menu-layer">
  <chunkify-settings-menu id="settings-menu" hidden anchor="auto" aria-label="Settings">
    <media-settings-menu-item>
      <svg slot="prefix" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 9a9 9 0 1 0 1 5M12 12l8-6"/><circle cx="12" cy="12" r="1"/></svg>
      Playback speed
      <span slot="description">Normal</span>
      <chunkify-playback-rate-menu slot="submenu" hidden aria-label="Playback speed">
        <span slot="title">Playback speed</span>
      </chunkify-playback-rate-menu>
    </media-settings-menu-item>
    <media-settings-menu-item>
      <svg slot="prefix" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></svg>
      Quality
      <chunkify-rendition-menu slot="submenu" hidden aria-label="Quality">
        <span slot="title">Quality</span>
      </chunkify-rendition-menu>
    </media-settings-menu-item>
    <media-settings-menu-item>
      <svg slot="prefix" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h3m3 0h4M7 14h6m3 0h1"/></svg>
      Subtitles
      <media-captions-menu slot="submenu" hidden aria-label="Subtitles">
        <span slot="title">Subtitles</span>
      </media-captions-menu>
    </media-settings-menu-item>
  </chunkify-settings-menu>
  </div>
</media-controller>
`;
