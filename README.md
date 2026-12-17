# Chunkify Player

Chunkify Player provides a Web Component and a typed React 19 wrapper that can
play HLS sources (`.m3u8`) and ordinary video sources such as MP4. It includes a
bundled default control theme.

| Package | Directory |
| --- | --- |
| `@chunkify/player` | `packages/player` |
| `@chunkify/player-react` | `packages/player-react` |
| `@chunkify/player-analytics` | `packages/analytics` |

Install the Web Component package:

```sh
npm install @chunkify/player
```

React applications can install the wrapper instead:

```sh
npm install @chunkify/player-react
```

## Web component

Import the package once, then use `<chunkify-player>`:

```js
import "@chunkify/player";
```

```html
<chunkify-player
  src="https://media.example.com/master.m3u8"
  poster="https://media.example.com/poster.jpg"
  thumbnails="https://media.example.com/thumbnails/images.vtt"
  controls
  playsinline
>
  <track default kind="captions" srclang="en" label="English"
    src="https://media.example.com/captions/en.vtt" />
</chunkify-player>
```

The component requires a browser DOM. Its main attributes and matching
JavaScript properties are:

| Attribute | Property | Purpose |
| --- | --- | --- |
| `src` | `src` | HLS manifest or ordinary video URL. |
| `type` | `type` | Optional source MIME type. Use `application/vnd.apple.mpegurl` for an HLS URL without `.m3u8`. |
| `poster` | `poster` | Poster image URL. |
| `thumbnails` | `thumbnails` | WebVTT thumbnail preview URL. |
| `preload` | `preload` | Standard preload value. Defaults to `metadata`. With `none`, media loads on Play or when the viewer chooses a point on the timeline. |
| `crossorigin` | `crossOrigin` | Standard media CORS setting. |
| `credentials` | `credentials` | Use `include` for signed-cookie playback. |
| `cap-rendition-to-player-size` | `capRenditionToPlayerSize` | Defaults to on for hls.js. Set to `"false"` to disable the size cap. |
| `theme` | `theme` | Registered theme name. Defaults to `default`. |
| `aspect-ratio` | `aspectRatio` | `portrait` for `9 / 16` or `landscape` for `16 / 9`. |
| `primary-color` | `primaryColor` | Control foreground color. |
| `secondary-color` | `secondaryColor` | Control background color. |
| `accent-color` | `accentColor` | Active control color. |
| `autoplay` | `autoplay` | Standard boolean autoplay setting. |
| `muted` | `muted` | Standard boolean muted setting. |
| `loop` | `loop` | Standard boolean loop setting. |
| `playsinline` | `playsInline` | Standard boolean inline playback setting. |
| `controls` | `controls` | Shows the themed controls. |
| `autoseektolive` | `autoSeekToLive` | Opts into seeking to the live edge. |
| `watermark-src` | `watermarkSrc` | Logo image URL. See [Watermark](#watermark). |
| `watermark-position` | `watermarkPosition` | `top-left`, `top-right`, `bottom-left` or `bottom-right`. Defaults to `top-right`. |
| `watermark-offset` | `watermarkOffset` | Distance from the corner, from 0 to 20% of the player's smaller side. Defaults to `3`. |
| `watermark-size` | `watermarkSize` | Logo size, from 1 to 300% of its default size. Defaults to `100`. |
| `watermark-opacity` | `watermarkOpacity` | Logo opacity, from 0 to 1. Defaults to `1`. |
| `watermark-autohide` | `watermarkAutohide` | Hides the logo with the controls. By default it stays visible. |
| `brand-src` | `brandSrc` | Logo shown in the control bar. See [Control-bar logo](#control-bar-logo). |
| `brand-href` | `brandHref` | Page the control-bar logo opens in a new tab. |
| `brand-label` | `brandLabel` | Accessible name of the control-bar logo, such as your company name. |

Boolean attributes follow HTML rules, so `controls="false"` still enables
controls. String properties accept `null` or `undefined` to remove their
attribute.

The player detects HLS from a `.m3u8` URL path by default. For a manifest URL
without that extension, set its MIME type explicitly:

```html
<chunkify-player src="https://media.example.com/videos/123/play"
  type="application/vnd.apple.mpegurl" controls></chunkify-player>
```

The React wrapper accepts the same `type` prop. `application/x-mpegURL` also
selects HLS. An explicit non-HLS type selects ordinary video playback.

The read-only `media` property returns the active media element. Read it again
after switching between HLS and MP4 because that change replaces the element.
The player forwards standard media events such as `play`, `pause`, `timeupdate`,
`ended`, and `error`. It also emits `mediachange` when it replaces the active
media element. During that event the previous element is paused but still holds
its position; the player releases its source right after.

With `controls` enabled, open the settings gear, then **Playback speed**, to
adjust the slider from 0.5× to 2× in 0.05× steps. **Reset** restores 1×. The menu
shows the current speed. You can also set `player.media.playbackRate` directly
and listen for `ratechange`, or `onRateChange` in React.

Settings also includes **Quality** when the playback engine exposes renditions.
Choose a resolution to force it, or **Auto** to restore adaptive selection. HD
and 4K badges identify resolutions of at least 720p and 2160p, respectively.
Auto shows the resolution currently playing and updates when it changes.
Manual selection overrides the automatic player-size cap and preserves whether
playback is paused or playing.
**Subtitles** lists available caption/subtitle tracks and an **Off** option.
The captions button in the control bar provides the same choices; both menus
stay in sync. Settings without available options are hidden.

For HLS playback through hls.js, automatic rendition selection is capped to
the displayed media size. Use `cap-rendition-to-player-size="false"` in HTML or
`capRenditionToPlayerSize={false}` in React to remove that cap. This attribute
accepts the string value `"false"`; it is not an HTML boolean attribute. Native
HLS rendition selection remains under the browser's control. Ordinary video
files such as MP4 have no rendition switching.

Playing video continues when you switch tabs, including muted video and sources
without an audio track. The player preserves the intent to play for the whole
time the tab is hidden and resumes browser pauses, including pauses that happen
later as more media loads. Pausing through the controls or `player.media.pause()`
clears that intent. Recovery stops if a play request is rejected or playback
does not advance between attempts. Browsers and operating systems can still
restrict background playback or suspend the page.

## Playback access

For a path-token CDN, pass the complete authorized URL as `src`. For
cookie-protected media, have the application backend set the cookie before
setting `src`, then enable credentials:

```html
<chunkify-player
  src="https://media.example.com/private/master.m3u8"
  credentials="include"
  controls
></chunkify-player>
```

`credentials="include"` sends eligible cookies with HLS playlists and segments
and with native video requests. It also sets the underlying media element's
`crossorigin` value to `use-credentials`, so no separate `crossorigin` attribute
is needed. The player does not create or sign cookies.

For cross-origin playback, the media origin must return
`Access-Control-Allow-Credentials: true` and an explicit
`Access-Control-Allow-Origin` matching the page origin. The cookie's domain and
path must cover the media URL. If the page and media are on different sites,
the cookie needs `SameSite=None; Secure`, and browser restrictions on third-party
cookies may still block it. Using app and media hosts on the same site avoids
that restriction.

For authorization, network, format, and decoding failures, the component
dispatches a sanitized `playback-error` event. Its detail contains `code`,
`message`, and `engine`, but never the source URL or token:

```js
player.addEventListener("playback-error", (event) => {
  console.log(event.detail.code, event.detail.engine);
});
```

After restoring access following a `playback-error`, call `player.retry()` to
reload the same source with the browser's current cookies. It returns `true`
when a failed source is retried and `false` when there is no failed source to
retry. It restarts loading; the viewer can then press Play. The React wrapper
exposes `retry()` through its ref.

The application remains responsible for creating, refreshing, and revoking
tokens and cookies. The player does not provide DRM.

## Tracks and thumbnails

Set `thumbnails` to the WebVTT URL generated for thumbnail previews. The player
adds the metadata track required by Media Chrome:

```html
<chunkify-player
  src="/master.m3u8"
  thumbnails="/thumbnails/images.vtt"
  controls
></chunkify-player>
```

Direct-child `<track>` elements are still mirrored into the active media
element for captions, subtitles, chapters, and custom metadata. An explicit
`<track kind="metadata" label="thumbnails">` takes precedence over the
`thumbnails` attribute.

When multiple caption or subtitle tracks are present, the captions control
opens a menu to choose a track or turn captions off.

Same-origin tracks need no CORS attribute. Public cross-origin tracks require
`crossorigin="anonymous"` and an `Access-Control-Allow-Origin` response header.
Cookie-protected cross-origin tracks use `credentials="include"`; the player
sets `use-credentials` internally.

## Appearance

The bundled `default` theme shows a full-width progress bar above one row of
flat controls on a bottom gradient. The `theme="default"` attribute is
optional. The progress bar uses `accent-color` when it is set, and white
otherwise.

The `classic` theme, a local adaptation of Player.style's Demuxed 2022 theme
with a floating control bar, remains available:

```html
<chunkify-player theme="classic" src="/master.m3u8" controls>
</chunkify-player>
```

Set its main colors directly on the player:

```html
<chunkify-player
  primary-color="#2563EB"
  secondary-color="#16A34A"
  accent-color="#DC2626"
  src="/master.m3u8"
  controls
></chunkify-player>
```

Button visibility uses CSS variables set to `none`:

```html
<chunkify-player
  style="--pip-button: none; --captions-button: none"
  src="/master.m3u8"
  controls
></chunkify-player>
```

Supported variables are `--play-button`, `--mute-button`,
`--captions-button`, `--settings-button`, `--pip-button`, `--fullscreen-button`,
`--airplay-button`, and `--cast-button`.
The settings gear also accepts `--playback-rate-button` as a fallback when
`--settings-button` is not set.

The media defaults to `object-fit: contain`, so its ratio is preserved. Common
player ratios have attribute shortcuts:

```html
<chunkify-player aspect-ratio="portrait" src="/portrait.mp4" controls>
</chunkify-player>

<chunkify-player aspect-ratio="landscape" src="/master.m3u8" controls>
</chunkify-player>
```

Ordinary CSS can override the preset or set another ratio:

```css
.customer-player {
  aspect-ratio: 4 / 5;
  --media-object-fit: cover;
  --media-object-position: 25% 50%;
}

.customer-player::part(theme) {
  --media-range-bar-color: #c4b5fd;
}
```

The component exposes `theme`, `media`, `watermark`, `brand` and `brand-logo` CSS parts. Other Media Chrome
variables can depend on the selected theme and are not part of Chunkify's
stable interface.

Applications can register a custom Media Chrome template with
`registerPlayerTheme(name, template)`. The template must provide a `media` slot
for the active video element. Unknown theme names fall back to `default`.

### Watermark

Show your logo in a corner of the player:

```html
<chunkify-player
  src="/master.m3u8"
  watermark-src="https://media.example.com/branding/logo.svg"
  watermark-position="bottom-right"
  watermark-offset="4"
  watermark-size="80"
  watermark-opacity="0.8"
  controls
></chunkify-player>
```

The logo's height is 10% of the player's smaller side, between 24px and 160px,
so square logos and wide wordmarks read at the same scale in landscape and
portrait players. Its width is capped at three times its height; a wider logo
is scaled down to fit. `watermark-size` scales the logo as a percentage of that
default size, from 1 to 300: `50` shows it at half size and `120` at 120%. `watermark-offset` sets the distance from the corner as a
percentage of that side, from 0 to 20. `watermark-opacity` makes the logo
semi-transparent, from 0 (invisible) to 1 (opaque, the default). While the
controls are shown, the logo moves clear of them, and it returns to its corner
when they hide. Add `watermark-autohide` to fade the logo out with the controls
instead; it then stays clear of them and keeps its opacity while shown. The logo stays visible in fullscreen, except on iPhone,
where Safari plays fullscreen video in its native player.

Use an SVG, or a PNG at least twice the largest size it is shown at, because
the logo scales up in fullscreen. Only `https:` and `data:image/` URLs are
shown. Any other value, or an image that fails to load, shows no logo. An
unknown position uses `top-right`, an offset outside 0 to 20, a size outside 1
to 300 and an opacity outside 0 to 1 are clamped. A missing or invalid offset,
size or opacity uses the default.

The logo loads as a plain image, so its host does not need CORS headers. If
your site sets a Content Security Policy, its `img-src` directive must allow
the logo's host. The logo never receives clicks, so it does not block the
player. Style it further through the `watermark` part, for example
`chunkify-player::part(watermark) { filter: grayscale(1); }`.

The watermark is for branding, not content protection: anyone can remove it in
the browser.

### Control-bar logo

Show your logo at the end of the control bar, after the fullscreen button, and
link it to your site:

```html
<chunkify-player
  src="/master.m3u8"
  brand-src="https://media.example.com/branding/wordmark.svg"
  brand-href="https://www.example.com"
  brand-label="Example Co"
  controls
></chunkify-player>
```

The logo is 20px tall and at most 96px wide, and hides with the controls.
Players narrower than 360px drop it so the main controls keep their room. Use
a light logo, such as a white SVG wordmark, so it matches the control icons.
Adjust its size with `--chunkify-brand-height` and `--chunkify-brand-max-width`
on the player.

`brand-href` opens in a new tab, and only `http:` and `https:` links are used.
Without a link, the logo is shown but not clickable. Set `brand-label` to name
the link for screen readers; it defaults to the link's host. Like the
watermark, only `https:` and `data:image/` logos are shown, and a logo that
fails to load shows nothing.

The bundled themes and custom themes with a `media-control-bar` show the logo.

## React

`@chunkify/player-react` provides typed props, event callbacks, and refs:

```tsx
import { useRef } from "react";
import {
  ChunkifyPlayer,
  type ChunkifyPlayerRef,
} from "@chunkify/player-react";

function Video({ src }: { src: string }) {
  const ref = useRef<ChunkifyPlayerRef>(null);

  return (
    <ChunkifyPlayer
      ref={ref}
      src={src}
      aspectRatio="landscape"
      controls
      playsInline
      onPlaying={(event) => {
        console.log(event.currentTarget.media.currentTime);
      }}
    />
  );
}
```

Web Component attributes use React-style names such as `crossOrigin`,
`aspectRatio`, `primaryColor`, `autoPlay`, `playsInline`, `autoSeekToLive`,
`watermarkSrc`, `watermarkPosition`, `watermarkOffset`, `watermarkSize`, `watermarkOpacity`, `watermarkAutohide`,
`brandSrc`, `brandHref`, `brandLabel`, and the [analytics](#playback-analytics) props such as `analyticsVideoId`.
Standard host props, `<track>` children, and the documented CSS variables are
also typed. The ref exposes the Web Component and its current `media` element.

The React entry is safe to import during server rendering. It renders nothing
on the server and loads the Web Component after mounting in the browser.

## Playback analytics

The player can send playback analytics to a Chunkify collector by itself. Add
the `analytics` attribute with a public ingest key and your video ID:

```html
<chunkify-player
  src="https://media.example.com/master.m3u8"
  controls
  analytics
  analytics-ingest-key="YOUR_PUBLIC_INGEST_KEY"
  analytics-video-id="video_123"
></chunkify-player>
```

Nothing is tracked unless `analytics` is present. Like `autoplay`, it is a
boolean attribute: `analytics="false"` still turns tracking on, so remove the
attribute (or set `player.analytics = false`) to turn it off.

| Attribute | Property | Meaning |
| --- | --- | --- |
| `analytics` | `analytics` | Turns tracking on. |
| `analytics-ingest-key` | `analyticsIngestKey` | Required. The collector's public, write-only ingest key. |
| `analytics-video-id` | `analyticsVideoId` | Required. Your video ID or Chunkify asset ID, sent as `video_id`. |
| `analytics-endpoint` | `analyticsEndpoint` | Your analytics server's URL, such as `https://analytics.example.com`; `/v1/events` is added when the URL has no path. A URL with a path, such as a proxy at `https://example.com/collector/v1/events`, is used as given. Defaults to Chunkify's hosted collector, `https://analytics.chunkify.dev`. |
| `analytics-video-title` | `analyticsVideoTitle` | Optional title, sent as `video_title`. |
| `analytics-user-id` | `analyticsUserId` | Optional pseudonymous ID of the signed-in user, sent as `user_id`. Never use an email address. |
| `analytics-environment` | `analyticsEnvironment` | Optional environment name, such as `production`. |
| `analytics-persist-viewer-id` | `analyticsPersistViewerId` | Defaults to on: the anonymous viewer ID is kept in `localStorage`. Set to `"false"` until the viewer consents to storage. |
| `analytics-custom-<key>` | `analyticsCustom` | Optional [custom dimensions](#custom-dimensions), such as `analytics-custom-plan="premium"`. |

In React, use the property names as props, for example
`<ChunkifyPlayer analytics analyticsIngestKey="…" analyticsVideoId="video_123" />`.

How it behaves:

- Attributes changed in the same task apply together. Change `src` and
  `analytics-video-id` together when switching videos: the current view ends as
  a source change and the next play starts a view for the new video.
- Each view reports how the source is delivered as `delivery_format`: `hls`
  when the player plays it as HLS, otherwise `file`, such as an MP4 static
  rendition. Reports can then tell HLS and file playback apart.
- Adding `analytics` during playback, for example after a consent banner,
  starts tracking at the next play. Removing it, or removing the player from
  the page, ends the current view.
- A missing ingest key or video ID, or an invalid setting such as a non-HTTPS
  endpoint, turns analytics off with a console warning. Playback is never
  affected.
- Do not also call `monitor()` on a player that has `analytics` set, or every
  event is sent twice.

### Custom dimensions

Add your own fields to filter and group views by, such as plan or A/B test
variant, with one `analytics-custom-<key>` attribute per field:

```html
<chunkify-player
  src="https://media.example.com/master.m3u8"
  analytics
  analytics-ingest-key="YOUR_PUBLIC_INGEST_KEY"
  analytics-video-id="video_123"
  analytics-custom-plan="premium"
  analytics-custom-ab_variant="b"
></chunkify-player>
```

The player sends them as `custom: { plan: "premium", ab_variant: "b" }` on each
view's `view_started` event. In JavaScript, the `analyticsCustom` property reads
them as an object and replaces them all when set; in React, pass the
`analyticsCustom` prop:

```js
player.analyticsCustom = { plan: "premium", seats: 5 }; // sent as { plan: "premium", seats: "5" }
```

- Use at most 10 keys of 1 to 40 lowercase letters, digits or underscores:
  `ab_variant`, not `ab-variant`. Values are text, up to 256 characters;
  numbers and booleans set through the property are sent as text, which is how
  the Chunkify collector stores and filters every custom value.
- A change applies from the next video (a new `src` or video ID), so a view is
  never split in two.
- Invalid custom dimensions are ignored with a console warning; tracking
  continues without them.
- Do not put personal data in custom dimensions; use `analytics-user-id` for the
  signed-in user.

For other destinations (Datadog, PostHog, OTLP, your own endpoint), typed
custom values, and other players, use the `@chunkify/player-analytics` package
directly. See [the analytics package README](packages/analytics/README.md) for
the API, the event schema, and limits.

## Development

Use Node.js 24 and npm 11:

```sh
npm ci
npx playwright install --with-deps --only-shell chromium firefox webkit
npm run check
```

To run the local examples:

```sh
npm run build
npm run build:react-fixtures
npm run serve
```

- `http://127.0.0.1:4173/examples/basic/`
- `http://127.0.0.1:4173/examples/theming/`
- `http://127.0.0.1:4173/examples/watermark/`
- `http://127.0.0.1:4173/examples/react/`
- `http://127.0.0.1:4173/examples/analytics/`

The repository uses TypeScript without Vite. Plain HTML examples use import
maps, and esbuild only prepares the React example and test fixture.

Asset readiness stays in the application. The player does not fetch asset
state, construct playback URLs, or show processing screens.

## License

Chunkify-authored code is licensed under [MIT](LICENSE). The `classic` theme,
adapted from Player.style, retains its MIT notice in
[`packages/player/THIRD_PARTY_NOTICES.md`](packages/player/THIRD_PARTY_NOTICES.md).
The player uses Mux's
[`hls-video-element`](https://github.com/muxinc/media-elements) and
[Media Chrome](https://github.com/muxinc/media-chrome) as runtime dependencies.
They retain their own licenses.
