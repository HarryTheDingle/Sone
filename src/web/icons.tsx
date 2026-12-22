const icon = (path: string) => () => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
    <path d={path} />
  </svg>
);

export const PlayIcon = icon("M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z");
export const PauseIcon = icon("M6 4h4v16H6zM14 4h4v16h-4z");
export const NextIcon = icon("M5 5v14a.8.8 0 0 0 1.25.66L16 13v6h3V5h-3v6L6.25 4.34A.8.8 0 0 0 5 5Z");
export const PreviousIcon = icon("M19 5v14a.8.8 0 0 1-1.25.66L8 13v6H5V5h3v6l9.75-6.66A.8.8 0 0 1 19 5Z");
export const DownloadIcon = icon("M11 4h2v8.2l3.1-3.1 1.4 1.4L12 16l-5.5-5.5 1.4-1.4 3.1 3.1zM5 18h14v2H5z");
