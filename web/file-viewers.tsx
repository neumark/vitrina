// Built-in MIME dispatch for file detail ([VIT-40](../tickets/VIT-40.md)).
import React from 'react';
import { GedcomViewer } from './gedcom-viewer.tsx';

export type ViewerProps = {
  url: string;
  title: string;
  onError: () => void;
  seekSeconds?: number;
};

function seek(element: HTMLMediaElement, seconds: number | undefined) {
  if (seconds !== undefined && Number.isFinite(seconds) && seconds >= 0)
    element.currentTime = Math.min(seconds, Number.isFinite(element.duration) ? element.duration : seconds);
}

function VideoViewer({ url, onError, seekSeconds }: ViewerProps) {
  return <video controls preload="metadata" src={url} onLoadedMetadata={event => seek(event.currentTarget, seekSeconds)} onError={onError}>
    Your browser cannot play this video.
  </video>;
}

function AudioViewer({ url, onError, seekSeconds }: ViewerProps) {
  return <audio controls preload="metadata" src={url} onLoadedMetadata={event => seek(event.currentTarget, seekSeconds)} onError={onError} />;
}

function ImageViewer({ url, title, onError }: ViewerProps) {
  return <img className="media-image" src={url} alt={title} onError={onError} />;
}

const mimeByExtension: ReadonlyMap<string, string> = new Map([
  ['mp4', 'video/mp4'], ['webm', 'video/webm'], ['mov', 'video/quicktime'],
  ['mp3', 'audio/mpeg'], ['m4a', 'audio/mp4'], ['ogg', 'audio/ogg'], ['wav', 'audio/wav'],
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
  ['gif', 'image/gif'], ['avif', 'image/avif'], ['pdf', 'application/pdf'], ['epub', 'application/epub+zip'],
  ['ged', 'text/vnd.familysearch.gedcom'],
]);

const viewers: ReadonlyMap<string, React.ComponentType<ViewerProps>> = new Map<string, React.ComponentType<ViewerProps>>([
  ['video/mp4', VideoViewer], ['video/webm', VideoViewer], ['video/quicktime', VideoViewer],
  ['audio/mpeg', AudioViewer], ['audio/mp4', AudioViewer], ['audio/ogg', AudioViewer], ['audio/wav', AudioViewer],
  ['image/jpeg', ImageViewer], ['image/png', ImageViewer], ['image/webp', ImageViewer], ['image/gif', ImageViewer], ['image/avif', ImageViewer],
  ['text/vnd.familysearch.gedcom', GedcomViewer],
]);

export function viewerFor(
  path: string,
  mimeTypes = mimeByExtension,
  registry = viewers,
) {
  const extension = /\.([^./]+)$/.exec(path)?.[1].toLowerCase();
  const mimeType = extension && mimeTypes.get(extension);
  return mimeType ? registry.get(mimeType) : undefined;
}

export class ViewerBoundary extends React.Component<{ onError: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}
