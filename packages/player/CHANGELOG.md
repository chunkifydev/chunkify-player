# Changelog

## [1.8.3](https://github.com/chunkifydev/chunkify-player/compare/player-v1.8.2...player-v1.8.3) (2026-12-17)


### Bug Fixes

* **player:** show and play the frame chosen before the first Play ([#72](https://github.com/chunkifydev/chunkify-player/issues/72)) ([f6d932f](https://github.com/chunkifydev/chunkify-player/commit/f6d932f128886a7c7a44fb98cffd8a0442b772ec))

## [1.8.2](https://github.com/chunkifydev/chunkify-player/compare/player-v1.8.1...player-v1.8.2) (2026-12-17)


### Bug Fixes

* **player:** keep the timeline while a playlist is growing ([#70](https://github.com/chunkifydev/chunkify-player/issues/70)) ([498db71](https://github.com/chunkifydev/chunkify-player/commit/498db714d0fc0c5226d3f815ad8510ae5e5891ec))

## [1.8.1](https://github.com/chunkifydev/chunkify-player/compare/player-v1.8.0...player-v1.8.1) (2026-12-03)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @chunkify/player-analytics bumped from 0.14.0 to 0.15.0

## [1.8.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.7.1...player-v1.8.0) (2026-12-01)


### Features

* **player:** add a watermark size setting ([#66](https://github.com/chunkifydev/chunkify-player/issues/66)) ([1f36da2](https://github.com/chunkifydev/chunkify-player/commit/1f36da289ab30e63c2afc7ce0b83c8e005fe476f))

## [1.7.1](https://github.com/chunkifydev/chunkify-player/compare/player-v1.7.0...player-v1.7.1) (2026-12-01)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @chunkify/player-analytics bumped from 0.13.0 to 0.14.0

## [1.7.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.6.0...player-v1.7.0) (2026-12-01)


### Features

* **player:** add a watermark opacity setting ([#63](https://github.com/chunkifydev/chunkify-player/issues/63)) ([c723784](https://github.com/chunkifydev/chunkify-player/commit/c72378412cfced9b195dd24da56b91bb5b224a90))

## [1.6.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.5.1...player-v1.6.0) (2026-11-30)


### Features

* **player:** add a control-bar logo ([#61](https://github.com/chunkifydev/chunkify-player/issues/61)) ([b3c6142](https://github.com/chunkifydev/chunkify-player/commit/b3c61429f820bf9e002e886aab2f7ab763c83a8e))
* **player:** add a logo watermark ([#60](https://github.com/chunkifydev/chunkify-player/issues/60)) ([e4448d0](https://github.com/chunkifydev/chunkify-player/commit/e4448d08ad9c948c90952fb9dd1f1f254defda95))
* **player:** redesign the default theme with flat bottom controls ([#58](https://github.com/chunkifydev/chunkify-player/issues/58)) ([3d2077b](https://github.com/chunkifydev/chunkify-player/commit/3d2077ba6cf675e2e37be227398efe3ed4103f42))

## [1.5.1](https://github.com/chunkifydev/chunkify-player/compare/player-v1.5.0...player-v1.5.1) (2026-11-24)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @chunkify/player-analytics bumped from 0.12.0 to 0.13.0

## [1.5.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.4.2...player-v1.5.0) (2026-11-18)


### Features

* **player:** send analytics to a Chunkify collector with attributes ([#43](https://github.com/chunkifydev/chunkify-player/issues/43)) ([8b5c387](https://github.com/chunkifydev/chunkify-player/commit/8b5c387c01c4630bccba5aa8cbc0c85083eaa9bd))


### Bug Fixes

* **analytics:** report the real playhead and played ranges on source changes and seeks ([#48](https://github.com/chunkifydev/chunkify-player/issues/48)) ([13992d7](https://github.com/chunkifydev/chunkify-player/commit/13992d7e213c93619629f76bba105e0f9ba1b9fe))
* **player:** re-issue an hls.js seek that never completes in WebKit ([#50](https://github.com/chunkifydev/chunkify-player/issues/50)) ([22ab3dd](https://github.com/chunkifydev/chunkify-player/commit/22ab3dd1b261391f532e5e95cc491193a5d0e7a3))
* **player:** restart hls.js playback that stalls inside buffered media ([#49](https://github.com/chunkifydev/chunkify-player/issues/49)) ([decdd96](https://github.com/chunkifydev/chunkify-player/commit/decdd965a753a7e4870996cb3697ffdc64df0f0a))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @chunkify/player-analytics bumped from 0.11.0 to 0.12.0

## [1.4.2](https://github.com/chunkifydev/chunkify-player/compare/player-v1.4.1...player-v1.4.2) (2026-11-12)


### Bug Fixes

* **player:** start growing HLS at the beginning with preload="none" ([#41](https://github.com/chunkifydev/chunkify-player/issues/41)) ([bfef15b](https://github.com/chunkifydev/chunkify-player/commit/bfef15be1a279e0fbd8bf88e4598c2e7bc62f570))

## [1.4.1](https://github.com/chunkifydev/chunkify-player/compare/player-v1.4.0...player-v1.4.1) (2026-11-11)


### Bug Fixes

* **player:** open settings menu above the gear in compact layout ([#39](https://github.com/chunkifydev/chunkify-player/issues/39)) ([ad77fbc](https://github.com/chunkifydev/chunkify-player/commit/ad77fbc06ee69e0d9fdff43f895c0684ca6796bc))

## [1.4.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.3.3...player-v1.4.0) (2026-11-02)


### Features

* **player:** add settings for speed, quality and subtitles ([#31](https://github.com/chunkifydev/chunkify-player/issues/31)) ([3e15eb0](https://github.com/chunkifydev/chunkify-player/commit/3e15eb0fbeadf2456b8c4955a3177db11c048756))

## [1.3.3](https://github.com/chunkifydev/chunkify-player/compare/player-v1.3.2...player-v1.3.3) (2026-11-02)


### Bug Fixes

* **player:** recover delayed background pauses ([#29](https://github.com/chunkifydev/chunkify-player/issues/29)) ([9021b7d](https://github.com/chunkifydev/chunkify-player/commit/9021b7d3a9cac48dd8c8bfba457cfae3a8981c70))

## [1.3.2](https://github.com/chunkifydev/chunkify-player/compare/player-v1.3.1...player-v1.3.2) (2026-10-31)


### Bug Fixes

* **player:** continue playback when tabs become hidden ([#27](https://github.com/chunkifydev/chunkify-player/issues/27)) ([050343e](https://github.com/chunkifydev/chunkify-player/commit/050343e1c80dffcf70a15dc4b60c1f8703c15d97))

## [1.3.1](https://github.com/chunkifydev/chunkify-player/compare/player-v1.3.0...player-v1.3.1) (2026-10-12)


### Bug Fixes

* **player:** start live HLS at the available beginning ([83d8b10](https://github.com/chunkifydev/chunkify-player/commit/83d8b10e40717cd34d7f32054756355ac396acdc))
* **player:** start live HLS at the available beginning ([5d028d7](https://github.com/chunkifydev/chunkify-player/commit/5d028d7a123ea543840274d8cb9f2224416cb609))

## [1.3.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.2.0...player-v1.3.0) (2026-10-01)


### Features

* **player:** add source retry and caption selection ([ff86645](https://github.com/chunkifydev/chunkify-player/commit/ff86645011a085c8be952ba67dfba81512f171a0))

## [1.2.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.1.0...player-v1.2.0) (2026-09-30)


### Features

* **player:** cap HLS quality to player size ([e539340](https://github.com/chunkifydev/chunkify-player/commit/e539340dc26396c58c83d2dc32835859f40970a5))
* **player:** expose HLS rendition size cap option ([4078221](https://github.com/chunkifydev/chunkify-player/commit/40782212d13e007fb2e56f5769071de3289b5080))

## [1.1.0](https://github.com/chunkifydev/chunkify-player/compare/player-v1.0.1...player-v1.1.0) (2026-09-28)


### Features

* add standalone telemetry integration for player media ([e4f5184](https://github.com/chunkifydev/chunkify-player/commit/e4f5184aac13a2c52a1b50a74206700c980fe27f))

## [1.0.1](https://github.com/chunkifydev/chunkify-player/compare/player-v1.0.0...player-v1.0.1) (2026-09-22)


### Documentation

* add npm package guides ([935ab75](https://github.com/chunkifydev/chunkify-player/commit/935ab75ffcee8f1dfe5230ca20203b060b439158))

## 1.0.0 (2026-09-22)


### Features

* add aspect ratio presets ([a320d86](https://github.com/chunkifydev/chunkify-player/commit/a320d8690ae83f13aedef36d77d5cc623ef70c09))
* add optional Instaplay theme ([f229aeb](https://github.com/chunkifydev/chunkify-player/commit/f229aebf341f7c82347827f51b09de16089da9a7))
* add thumbnail preview attribute ([961e6a0](https://github.com/chunkifydev/chunkify-player/commit/961e6a0e05f4dbc60a0fd23a8d24b86440c555df))
* expose live auto-seek control ([585bd3a](https://github.com/chunkifydev/chunkify-player/commit/585bd3a1dda2f5096949b9c720b790f4fe02ae75))
* expose theme control variables ([b86f5e4](https://github.com/chunkifydev/chunkify-player/commit/b86f5e444dca510db70bf70a40685e649683fd9e))
* make live auto-seek opt-in ([b0f5ad6](https://github.com/chunkifydev/chunkify-player/commit/b0f5ad69246ff6f7e3f46ba7ea707a04676e75e2))
* mirror standard media tracks ([114612d](https://github.com/chunkifydev/chunkify-player/commit/114612d60225d3b430eb456ba18225107bd3ea50))
* own and register player themes ([237aaf3](https://github.com/chunkifydev/chunkify-player/commit/237aaf30cad63b04e2cf9dd729d2fd58b7c285d0))
* simplify player color customization ([23d970d](https://github.com/chunkifydev/chunkify-player/commit/23d970df8fba9b78617b478c92845cdfa128f063))
* support credentialed private playback ([645c22a](https://github.com/chunkifydev/chunkify-player/commit/645c22a846efeb43a4151114cc9ef90fad61e97e))


### Bug Fixes

* center Demuxed control icons ([a2c13dd](https://github.com/chunkifydev/chunkify-player/commit/a2c13dd98eda75a5974dc68223348eea13fa297d))
* contain vertical media in player ([882f697](https://github.com/chunkifydev/chunkify-player/commit/882f6978c4cdab8dba3357f5c8e6b0211564ee6b))
* preserve media aspect ratios ([abf5053](https://github.com/chunkifydev/chunkify-player/commit/abf5053a990899d0c1db6c656cc6a4daa3a72423))
* preserve unavailable control hiding ([43b3ade](https://github.com/chunkifydev/chunkify-player/commit/43b3ade6b6f47c22ffcfc141ed641954562777e9))


### Documentation

* consolidate project documentation ([a5d9144](https://github.com/chunkifydev/chunkify-player/commit/a5d9144755382d79f5ef562e3fdc9bddab80ec59))
* explain private playback testing ([6df1255](https://github.com/chunkifydev/chunkify-player/commit/6df1255e5461f61cb858d1c5a0ba21a8ce4ce1a7))


### Refactors

* simplify player around hls video element ([72f91e6](https://github.com/chunkifydev/chunkify-player/commit/72f91e6915483de1068013c799b461c9ae96bbfa))
* use a single default theme ([a473176](https://github.com/chunkifydev/chunkify-player/commit/a473176b8dca84b1ab2b066f158fd7365c8dae1b))
