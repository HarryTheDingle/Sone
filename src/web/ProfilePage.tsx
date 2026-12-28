import { ACCENTS, type Accent } from "../app/theme";
import type { Album, UserProfile } from "../shared/types";
import { InstallAppCard } from "./InstallAppBanner";
import type { LibraryScope } from "./useLibrary";
import { useShared } from "./usePersonal";

interface ProfilePageProps {
  profile: UserProfile | null;
  albums: Album[];
  scope: LibraryScope;
  onScopeChange(scope: LibraryScope): void;
  accent: Accent;
  onAccentChange(accent: Accent): void;
  say(message: string): void;
}

export function ProfilePage({ profile, albums, scope, onScopeChange, accent, onAccentChange, say }: ProfilePageProps) {
  const { personal } = useShared();
  const musicCount = albums.filter((a) => a.kind !== "audiobook").length;
  const audiobookCount = albums.filter((a) => a.kind === "audiobook").length;
  const favouritesCount = personal.favourites?.length ?? 0;
  const playlistsCount = personal.playlists?.length ?? 0;

  return (
    <section className="profile-page">
      <div className="profile-header">
        <div className="profile-avatar-lg" aria-hidden="true">
          {profile?.initials ?? "?"}
        </div>
        <div className="profile-identity">
          <p className="eyebrow">Profile</p>
          <h1>{profile?.name ?? "Signed-in Profile"}</h1>
          {profile?.email && <p className="profile-email">{profile.email}</p>}
        </div>
      </div>

      <div className="profile-stats">
        <a className="profile-stat" href="#albums">
          <strong>{musicCount}</strong>
          <span>Music Albums</span>
        </a>
        <a className="profile-stat" href="#audiobooks">
          <strong>{audiobookCount}</strong>
          <span>Audiobooks</span>
        </a>
        <a className="profile-stat" href="#favourites">
          <strong>{favouritesCount}</strong>
          <span>Liked Songs</span>
        </a>
        <a className="profile-stat" href="#playlists">
          <strong>{playlistsCount}</strong>
          <span>Playlists</span>
        </a>
      </div>

      <div className="profile-card">
        <h2>Colour</h2>
        <p className="profile-desc">Choose Sone's glow and accent colour on this device.</p>
        <div className="swatches" role="group" aria-label="Colour">
          {(Object.keys(ACCENTS) as Accent[]).map((name) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={name === accent}
              style={{ background: ACCENTS[name] }}
              onClick={() => onAccentChange(name)}
            />
          ))}
        </div>
      </div>

      <div className="profile-card">
        <h2>Library Scope</h2>
        <p className="profile-desc">
          Your liked songs, playlists, wishlist, listening stats, saved Easynews tracks, and free albums are always
          private to your email profile. Choose whether to view only your TorBox additions or the entire household
          TorBox library.
        </p>
        <div className="profile-scope-toggle" role="group" aria-label="Library scope">
          <button
            type="button"
            className={scope === "mine" ? "primary" : "secondary"}
            aria-pressed={scope === "mine"}
            onClick={() => onScopeChange("mine")}
          >
            My Profile
          </button>
          <button
            type="button"
            className={scope === "all" ? "primary" : "secondary"}
            aria-pressed={scope === "all"}
            onClick={() => onScopeChange("all")}
          >
            All Household
          </button>
        </div>
      </div>

      <InstallAppCard say={say} />

      <div className="profile-card">
        <h2>Switch Account</h2>
        <p className="profile-desc">
          Sign out to log in with a different Lumen email address on this device.
        </p>
        <button
          type="button"
          className="secondary profile-signout"
          onClick={() => {
            void fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).finally(() => {
              location.reload();
            });
          }}
        >
          Sign out / Switch account
        </button>
      </div>
    </section>
  );
}
