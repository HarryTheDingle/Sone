import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { browser } from "./browser";

export interface QueueItem {
  key: number;
  trackId: string;
  albumId: string;
  title: string;
  artist: string;
  album: string;
  isBook: boolean;
  path: string;
  format: string;
  art: string[];
}

export type Repeat = "off" | "all" | "one";
export type Sleep = { until: number } | { atTime: number } | { atEnd: true };

/** How far an audiobook has been listened to on this phone. */
export interface Place {
  albumId: string;
  trackId: string;
  time: number;
  duration: number;
  updatedAt: number;
}

export interface PlayerState {
  /** Which place in the queue is playing, or -1 when nothing is. */
  key: number;
  playId: number;
  playing: boolean;
  loading: boolean;
  time: number;
  duration: number;
  rate: number;
  repeat: Repeat;
  error: string | null;
  places: Record<string, Place>;
  sleep: Sleep | null;
  /** Where the phone was up to when the app was last closed. */
  last: { key: number; time: number; duration: number } | null;
}

export interface SavedFile {
  url: string;
  bytes: number;
}

export interface DownloadChange {
  id: string;
  progress?: number;
  done?: boolean;
  failed?: boolean;
}

/** What the phone does for the app. SonePlugin.swift and SonePlugin.kt have the other half. */
export interface Native {
  info(): Promise<{ version: string; platform: "ios" | "android" | "web"; signedIn: boolean; server: string }>;
  signIn(call?: { email?: string; password?: string; token?: string }): Promise<{ signedIn: boolean; error?: string }>;
  signOut(): Promise<void>;
  /** Calls the website. Fails with a code of SIGNED_OUT, OFFLINE or UNEXPECTED. */
  request(call: { method: string; path: string; body?: string }): Promise<{ status: number; body: string }>;
  /** Fetches the first cover that exists and keeps it on the phone. */
  cover(call: { art: string[] }): Promise<{ url: string }>;
  tint(call: { art: string[] }): Promise<{ color: string }>;
  open(call: { url: string }): Promise<void>;
  /** Fetches a new version of the app and asks to install it. Android only. */
  install(call: { path: string }): Promise<void>;
  /** Goes to the home screen. Android only. */
  leave(): Promise<void>;
  tap(): Promise<void>;
  showOutputs(): Promise<void>;
  read(call: { key: string }): Promise<{ value: string | null }>;
  write(call: { key: string; value: string }): Promise<void>;

  setQueue(call: { items: QueueItem[]; index: number; time: number; duration: number; play: boolean }): Promise<void>;
  /** Replaces everything after a place in the queue. */
  setUpcoming(call: { after: number; items: QueueItem[] }): Promise<void>;
  jump(call: { key: number }): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  seek(call: { time: number }): Promise<void>;
  setRate(call: { rate: number }): Promise<void>;
  setRepeat(call: { mode: Repeat }): Promise<void>;
  setSleep(call: { minutes?: number; atTime?: number; atEnd?: boolean }): Promise<void>;
  state(): Promise<PlayerState>;

  download(call: { files: { id: string; path: string; format: string }[] }): Promise<void>;
  cancelDownloads(call: { ids: string[] }): Promise<void>;
  removeDownloads(call: { ids: string[] }): Promise<void>;
  downloads(): Promise<{ files: Record<string, SavedFile>; active: Record<string, number> }>;

  addListener(event: "player", listener: (state: PlayerState) => void): Promise<PluginListenerHandle>;
  addListener(event: "download", listener: (change: DownloadChange) => void): Promise<PluginListenerHandle>;
  /** `back` is Android's back button or gesture. */
  addListener(event: "signedOut" | "opened" | "back", listener: () => void): Promise<PluginListenerHandle>;
}

export const onPhone = Capacitor.isNativePlatform();

export const native: Native = onPhone ? registerPlugin<Native>("Sone") : browser();

/** Turns the address of a file on the phone into one the app's pages can show. */
export const showable = (url: string) => (url.startsWith("file:") ? Capacitor.convertFileSrc(url) : url);

/** Listens for as long as a component is shown. Returns what an effect should clean up with. */
export function listen(started: Promise<PluginListenerHandle>): () => void {
  return () => void started.then((handle) => handle.remove());
}
