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
export const HeartIcon = icon("M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1Zm0-2.8 6.4-6.2a3 3 0 0 0-4.3-4.3L12 9.3 9.9 7.2a3 3 0 0 0-4.3 4.3Z");
export const HeartFullIcon = icon("M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1Z");
export const MoreIcon = icon("M10.2 5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0ZM10.2 12a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0ZM10.2 19a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 0 0-3.6 0Z");
export const ShuffleIcon = icon("M16 4.5 20.5 8 16 11.5V9h-1.6L8 17H3v-2h4l6.4-8H16zM3 7h5l1.9 2.4-1.3 1.6L7 9H3zm9.1 5.2L14.400 15H16v-2.500l4.500 3.500-4.500 3.500V17h-2.600l-2.600-3.200z");
export const QueueIcon = icon("M3 6h18v2H3zM3 11h11v2H3zM3 16h11v2H3zM17 11.500l5 3.250-5 3.250z");
export const UpIcon = icon("m12 7 6.500 6.500-1.500 1.500-5-5-5 5-1.500-1.500z");
export const DownIcon = icon("m12 17-6.500-6.500L7 9l5 5 5-5 1.500 1.500z");
export const RemoveIcon = icon("m6.400 5 5.600 5.600L17.600 5 19 6.400 13.400 12l5.600 5.600-1.400 1.400-5.600-5.600L6.400 19 5 17.600l5.600-5.600L5 6.400z");
