import type { ReactNode } from "react";

/** Drawn as lines, to sit lightly over the ribbons. */
const line = (shape: ReactNode) => () => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {shape}
  </svg>
);
const solid = (shape: ReactNode) => () => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
    {shape}
  </svg>
);

const HEART = "M12 20.2C7.2 16.6 3.8 13.5 3.8 9.6A4.5 4.5 0 0 1 12 7.1a4.5 4.5 0 0 1 8.2 2.5c0 3.9-3.4 7-8.2 10.6Z";

export const HomeIcon = line(<path d="M4 11.2 12 4.5l8 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4V15h-5v5.5h-4A1.5 1.5 0 0 1 4 19Z" />);
export const SearchIcon = line(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>);
export const LibraryIcon = line(<path d="M5 4.5v15M10 4.5v15M14.5 5.2l4.3 14" />);
export const BookIcon = line(<><path d="M12 6.8C10 5.4 7.3 5 4 5.2v13c3.3-.2 6 .2 8 1.6 2-1.4 4.7-1.8 8-1.6v-13c-3.3-.2-6 .2-8 1.6Z" /><path d="M12 6.8v13" /></>);
export const HeartIcon = line(<path d={HEART} />);
export const HeartFullIcon = solid(<path d={HEART} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />);
export const PlayIcon = solid(<path d="M7 5.1v13.8a1.1 1.1 0 0 0 1.7.93l10.7-6.9a1.1 1.1 0 0 0 0-1.86L8.7 4.17A1.1 1.1 0 0 0 7 5.1Z" />);
export const PauseIcon = solid(<><rect x="6" y="4.5" width="4.2" height="15" rx="1.3" /><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.3" /></>);
export const NextIcon = solid(<><path d="M5 6v12a1 1 0 0 0 1.56.83l8.9-6a1 1 0 0 0 0-1.66l-8.9-6A1 1 0 0 0 5 6Z" /><rect x="16.6" y="5" width="2.6" height="14" rx="1.2" /></>);
export const PreviousIcon = solid(<><path d="M19 6v12a1 1 0 0 1-1.56.83l-8.9-6a1 1 0 0 1 0-1.66l8.9-6A1 1 0 0 1 19 6Z" /><rect x="4.8" y="5" width="2.6" height="14" rx="1.2" /></>);
export const ShuffleIcon = line(<path d="M3.5 7h3.2c1.3 0 2.3.6 3 1.6l4.6 6.8c.7 1 1.7 1.6 3 1.6h3.2M3.5 17h3.2c1.3 0 2.3-.6 3-1.6M14.3 8.6c.7-1 1.7-1.6 3-1.6h3.2M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5" />);
export const RepeatIcon = line(<path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H19M16.5 4.5 19 7l-2.5 2.5M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5M7.5 19.5 5 17l2.5-2.5" />);
export const RepeatOneIcon = line(<><path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H19M16.5 4.5 19 7l-2.5 2.5M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5M7.5 19.5 5 17l2.5-2.5" /><path d="M11.2 10.9 12.5 10v4" strokeWidth="1.6" /></>);
export const QueueIcon = line(<path d="M4 6.5h16M4 12h10M4 17.5h10M17.5 11.5v7l4-3.5Z" />);
export const MoreIcon = solid(<><circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" /></>);
export const BackIcon = line(<path d="M14.5 5 7.5 12l7 7" strokeWidth="2.2" />);
export const ForwardIcon = line(<path d="m9.5 6 6 6-6 6" />);
export const DownIcon = line(<path d="m5.5 9 6.5 6.5L18.5 9" strokeWidth="2.2" />);
export const PlusIcon = line(<path d="M12 5v14M5 12h14" />);
export const CheckIcon = line(<path d="m5 12.5 4.5 4.5L19 7.5" strokeWidth="2.2" />);
export const CloseIcon = line(<path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />);
export const DownloadIcon = line(<path d="M12 4.5v10M8 11l4 4 4-4M5 19.5h14" />);
export const SavedIcon = solid(<path fillRule="evenodd" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm.9 4.5v6.3l2.1-2.1 1.3 1.3-4.3 4.3L7.7 13 9 11.7l2.1 2.1V7.5Z" />);
export const MoonIcon = line(<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z" />);
export const AirPlayIcon = line(<><path d="M7 16.5H5.5A1.5 1.5 0 0 1 4 15V7a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 20 7v8a1.5 1.5 0 0 1-1.5 1.5H17" /><path d="m12 14 4.5 5.5h-9Z" fill="currentColor" /></>);
export const TrashIcon = line(<path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5" />);
export const EditIcon = line(<path d="m5 19 .8-3.6L15.9 5.3a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1L8.6 18.2Z" />);
export const RefreshIcon = line(<path d="M19 12a7 7 0 1 1-2.05-4.95L19.5 9.5M19.5 5v4.5H15" />);
export const GripIcon = line(<path d="M5 9h14M5 15h14" />);
export const DiscIcon = line(<><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.2" /></>);
export const ArtistIcon = line(<><circle cx="12" cy="8.2" r="3.7" /><path d="M5 19.5c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5" /></>);
export const ListIcon = line(<><path d="M4 6.5h11M4 11.5h11M4 16.5h6" /><circle cx="15.8" cy="17" r="2.3" /><path d="M18.1 17V9.5l2.4 1" /></>);
export const WishIcon = line(<path d="M7 4.5h10A1.5 1.5 0 0 1 18.5 6v14L12 15.8 5.5 20V6A1.5 1.5 0 0 1 7 4.5Z" />);
export const WishFullIcon = solid(<path d="M7 4.5h10A1.5 1.5 0 0 1 18.5 6v14L12 15.8 5.5 20V6A1.5 1.5 0 0 1 7 4.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />);
export const ChartIcon = line(<path d="M5 19.5v-6M10 19.5V9M15 19.5v-8M20 19.5V5" />);
export const PhoneIcon = line(<><rect x="7" y="3.5" width="10" height="17" rx="2.2" /><path d="M11 17.5h2" /></>);
export const ExternalIcon = line(<path d="M13.5 5H19v5.5M19 5l-8 8M10 6H6.5A1.5 1.5 0 0 0 5 7.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V14" />);
export const PlayNextIcon = line(<path d="M4 6.5h9M4 12h6M4 17.5h16M16 5v7l5-3.5Z" />);
export const AddToListIcon = line(<path d="M4 6.5h16M4 12h9M4 17.5h9M18 12v7M14.5 15.5h7" />);
