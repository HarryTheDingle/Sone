const icon = (path: string) => () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
    <path d={path} />
  </svg>
);

export const PlayIcon = icon("M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z");
export const PauseIcon = icon("M6 4h4v16H6zM14 4h4v16h-4z");
export const NextIcon = icon("M5 5v14a.8.8 0 0 0 1.25.66L16 13v6h3V5h-3v6L6.25 4.34A1 1 0 0 0 5 5Z");
export const PreviousIcon = icon("M19 5v14a.8.8 0 0 1-1.25.66L8 13v6H5V5h3v6l9.75-6.66A.8.8 0 0 1 19 5Z");
export const DownloadIcon = icon("M11 4h2v8.2l3.1-3.1 1.4 1.4L12 16l-5.5-5.5 1.4-1.4 3.1 3.1zM5 18h14v2H5z");
export const HeartIcon = icon("M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1Zm0-2.8 6.4-6.2a3 3 0 0 0-4.3-4.3L12 9.3 9.9 7.2a3 3 0 0 0-4.3 4.3Z");
export const HeartFullIcon = icon("M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1Z");
export const MoreIcon = icon("M10.2 5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0ZM10.2 12a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0ZM10.2 19a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0Z");
export const ShuffleIcon = icon("M16 4.5 20.5 8 16 11.5V9h-1.6L8 17H3v-2h4l6.4-8H16zM3 7h5l1.9 2.4-1.3 1.6L7 9H3zm9.1 5.2L14.4 15H16v-2.5l4.5 3.5-4.5 3.5V17h-2.6l-2.6-3.2z");
export const QueueIcon = icon("M3 6h18v2H3zM3 11h11v2H3zM3 16h11v2H3zM17 11.5l5 3.25-5 3.25z");
export const UpIcon = icon("m12 7 6.5 6.5-1.5 1.5-5-5-5 5-1.5-1.5z");
export const DownIcon = icon("m12 17-6.5-6.5L7 9l5 5 5-5 1.5 1.5z");
export const RemoveIcon = icon("m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z");

export const HomeIcon = icon("M12 3.2 3 10.4V21h6.5v-6.2h5V21H21V10.4L12 3.2z");
export const SearchIcon = icon("M10.5 3.5a7 7 0 1 0 4.38 12.46l4.83 4.83 1.42-1.42-4.83-4.83A7 7 0 0 0 10.5 3.5Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z");
export const CompassIcon = icon("M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm3.9 6.1-2.1 5.7-5.7 2.1 2.1-5.7 5.7-2.1ZM12 11a1 1 0 1 0 1 1 1 1 0 0 0-1-1Z");
export const LibraryIcon = icon("M4 4h2v16H4V4zm5 0h2v16H9V4zm5.1 0 5.4 15.2-1.9.7L12.2 4.7l1.9-.7z");
export const PlusIcon = icon("M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4z");
export const VolumeIcon = icon("M3 9v6h4l5 4V5L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z");
export const ChartIcon = icon("M4 19h16v2H4v-2zm2-7h3v5H6v-5zm5-5h3v10h-3V7zm5 3h3v7h-3v-7z");
export const CheckIcon = icon("M9.55 17.6 4.2 12.25l1.4-1.4 3.95 3.95 8.85-8.85 1.4 1.4-10.25 10.25z");
export const RefreshIcon = icon("M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z");
export const BackIcon = icon("M15.4 5 8.4 12l7 7-1.4 1.4L5.6 12l8.4-8.4L15.4 5z");
export const ForwardIcon = icon("M8.6 5 15.6 12l-7 7 1.4 1.4 8.4-8.4L10 3.6 8.6 5z");
export const BookIcon = icon("M6 4h11a2 2 0 0 1 2 2v13a1 1 0 0 1-1.45.9L14 18.12l-3.55 1.78A1 1 0 0 1 9 19V6H6v13H4V6a2 2 0 0 1 2-2Zm5 2v11.38l3-1.5 3 1.5V6h-6Z");
