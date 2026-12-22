import { createContext, useContext, type ReactNode } from "react";
import type { Album, UserProfile } from "../shared/types";
import type { OwnedAlbums } from "../web/owned";
import type { LibraryScope } from "../web/useLibrary";
import type { PersonalMusic } from "../web/usePersonal";
import type { Song } from "../web/useQueue";
import type { Place } from "./native";
import type { Nav } from "./routes";
import type { Accent } from "./theme";
import type { Update } from "./useUpdate";
import type { PhonePlayer } from "./usePhonePlayer";
import type { Saved } from "./useSaved";

export interface Shared {
  nav: Nav;
  albums: Album[];
  songs: Map<string, Song>;
  owned: OwnedAlbums;
  /** `albums` is null until they've loaded, when it isn't known yet whether there are any. */
  library: { albums: Album[] | null; loading: boolean; error: string | null; scope: LibraryScope; setScope(scope: LibraryScope): void; reload(fresh: boolean): Promise<void> };
  personal: PersonalMusic;
  player: PhonePlayer;
  saved: Saved;
  profile: UserProfile | null;
  update: Update;
  accent: Accent;
  setAccent(accent: Accent): void;
  /** Albums played lately, newest first. */
  recent: Album[];
  placeOf(albumId: string): Place | null;
  /** Shows a short message. */
  say(message: string): void;
  /** Slides something up from the bottom, or puts it away with null. */
  showSheet(sheet: ReactNode): void;
  signIn(): void;
  signOut(): void;
}

export const SharedContext = createContext<Shared | null>(null);

export function useShared(): Shared {
  const shared = useContext(SharedContext);
  if (!shared) throw new Error("SharedContext is missing");
  return shared;
}
