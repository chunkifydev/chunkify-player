"use client";

import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DOMAttributes,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import type {
  ChunkifyPlayer as PlayerElement,
  PlaybackErrorDetail,
  PlayerAspectRatio,
  PlayerAnalyticsCustom,
  PlayerCredentials,
  WatermarkPosition,
} from "@chunkify/player";

const mediaEvents = {
  onAbort: "abort",
  onCanPlay: "canplay",
  onCanPlayThrough: "canplaythrough",
  onDurationChange: "durationchange",
  onEmptied: "emptied",
  onEnded: "ended",
  onError: "error",
  onLoadedData: "loadeddata",
  onLoadedMetadata: "loadedmetadata",
  onLoadStart: "loadstart",
  onPause: "pause",
  onPlay: "play",
  onPlaying: "playing",
  onProgress: "progress",
  onRateChange: "ratechange",
  onResize: "resize",
  onSeeked: "seeked",
  onSeeking: "seeking",
  onStalled: "stalled",
  onSuspend: "suspend",
  onTimeUpdate: "timeupdate",
  onVolumeChange: "volumechange",
  onWaiting: "waiting",
  onPlaybackError: "playback-error",
} as const;

const callbackNames = Object.keys(mediaEvents) as Array<keyof typeof mediaEvents>;

export type ChunkifyPlayerRef = PlayerElement;
export type PlayerMediaEvent = Event & { readonly currentTarget: PlayerElement };
export type PlayerPlaybackErrorEvent = CustomEvent<PlaybackErrorDetail> & {
  readonly currentTarget: PlayerElement;
};
type MediaCallbacks = {
  [K in keyof typeof mediaEvents]?: ((event: K extends "onPlaybackError"
    ? PlayerPlaybackErrorEvent
    : PlayerMediaEvent) => void) | undefined;
};

export type ChunkifyPlayerStyle = CSSProperties & {
  "--media-object-fit"?: CSSProperties["objectFit"] | undefined;
  "--media-object-position"?: CSSProperties["objectPosition"] | undefined;
  "--play-button"?: CSSProperties["display"] | undefined;
  "--mute-button"?: CSSProperties["display"] | undefined;
  "--captions-button"?: CSSProperties["display"] | undefined;
  "--playback-rate-button"?: CSSProperties["display"] | undefined;
  "--settings-button"?: CSSProperties["display"] | undefined;
  "--pip-button"?: CSSProperties["display"] | undefined;
  "--fullscreen-button"?: CSSProperties["display"] | undefined;
  "--airplay-button"?: CSSProperties["display"] | undefined;
  "--cast-button"?: CSSProperties["display"] | undefined;
  "--chunkify-brand-height"?: CSSProperties["height"] | undefined;
  "--chunkify-brand-max-width"?: CSSProperties["maxWidth"] | undefined;
};
type HostProps = Omit<
  HTMLAttributes<PlayerElement>,
  keyof DOMAttributes<PlayerElement> | "style"
> & { style?: ChunkifyPlayerStyle | undefined };

export type ChunkifyPlayerProps = HostProps & MediaCallbacks & {
  children?: ReactNode | undefined;
  ref?: Ref<ChunkifyPlayerRef> | undefined;
  src?: string | null | undefined;
  type?: string | null | undefined;
  poster?: string | null | undefined;
  thumbnails?: string | null | undefined;
  preload?: string | null | undefined;
  crossOrigin?: string | null | undefined;
  credentials?: PlayerCredentials | null | undefined;
  capRenditionToPlayerSize?: boolean | undefined;
  theme?: string | null | undefined;
  aspectRatio?: PlayerAspectRatio | null | undefined;
  primaryColor?: string | null | undefined;
  secondaryColor?: string | null | undefined;
  accentColor?: string | null | undefined;
  autoPlay?: boolean | undefined;
  loop?: boolean | undefined;
  muted?: boolean | undefined;
  autoSeekToLive?: boolean | undefined;
  controls?: boolean | undefined;
  playsInline?: boolean | undefined;
  analytics?: boolean | undefined;
  analyticsIngestKey?: string | null | undefined;
  analyticsVideoId?: string | null | undefined;
  analyticsEndpoint?: string | null | undefined;
  analyticsVideoTitle?: string | null | undefined;
  analyticsUserId?: string | null | undefined;
  analyticsEnvironment?: string | null | undefined;
  analyticsPersistViewerId?: boolean | undefined;
  analyticsCustom?: PlayerAnalyticsCustom | null | undefined;
  watermarkSrc?: string | null | undefined;
  watermarkPosition?: WatermarkPosition | null | undefined;
  watermarkOffset?: number | null | undefined;
  watermarkSize?: number | null | undefined;
  watermarkOpacity?: number | null | undefined;
  watermarkAutohide?: boolean | undefined;
  brandSrc?: string | null | undefined;
  brandHref?: string | null | undefined;
  brandLabel?: string | null | undefined;
};

export function ChunkifyPlayer(props: ChunkifyPlayerProps): ReactElement | null {
  const { ref, ...hostProps } = props;
  const elementRef = useRef<PlayerElement | null>(null);
  const attachRef = useCallback((element: PlayerElement | null) => {
    elementRef.current = element;
    const cleanup = typeof ref === "function" ? ref(element) : undefined;
    if (ref && typeof ref !== "function") ref.current = element;
    return () => {
      elementRef.current = null;
      if (typeof cleanup === "function") cleanup();
      else if (typeof ref === "function") ref(null);
      else if (ref) ref.current = null;
    };
  }, [ref]);
  const [registered, setRegistered] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);

  useEffect(() => {
    let active = true;
    void import("@chunkify/player").then(
      () => { if (active) setRegistered(true); },
      (error: unknown) => { if (active) setFailure({ error }); },
    );
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const removeListeners: Array<() => void> = [];
    for (const name of callbackNames) {
      const callback = props[name];
      if (!callback) continue;
      const listener = (event: Event) => {
        if (name === "onPlaybackError") props[name]?.(event as PlayerPlaybackErrorEvent);
        else props[name]?.(event as PlayerMediaEvent);
      };
      element.addEventListener(mediaEvents[name], listener);
      removeListeners.push(() => element.removeEventListener(mediaEvents[name], listener));
    }
    return () => { for (const remove of removeListeners) remove(); };
  }, [registered, props]);

  if (failure) throw failure.error;
  if (!registered) return null;

  const elementProps: Record<string, unknown> = {
    ...hostProps,
    ref: attachRef,
    autoPlay: props.autoPlay ?? false,
    muted: props.muted ?? false,
    loop: props.loop ?? false,
    playsInline: props.playsInline ?? false,
    controls: props.controls ?? false,
    autoSeekToLive: props.autoSeekToLive ?? false,
    capRenditionToPlayerSize: props.capRenditionToPlayerSize ?? true,
    analytics: props.analytics ?? false,
    analyticsPersistViewerId: props.analyticsPersistViewerId ?? true,
    watermarkAutohide: props.watermarkAutohide ?? false,
  };
  for (const name of callbackNames) delete elementProps[name];
  return createElement("chunkify-player", elementProps);
}
