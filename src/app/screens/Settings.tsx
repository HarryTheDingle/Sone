import { useState } from "react";
import { useShared } from "../context";
import { PhoneIcon, RefreshIcon } from "../icons";
import { ACCENTS, type Accent } from "../theme";
import { sizeOf } from "../useSaved";
import { BackHeader, count, Row, Section, Segments, tap } from "../ui";

const SCOPES = [
  { value: "mine", label: "Mine" },
  { value: "all", label: "Everyone's" },
] as const;

export function Settings() {
  const { accent, albums, library, nav, profile, saved, say, setAccent, signOut, update } = useShared();
  const [checking, setChecking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const files = Object.values(saved.files);
  const books = albums.filter((album) => album.kind === "audiobook").length;

  async function check() {
    setChecking(true);
    try {
      if (!(await update.check())) say("You have the newest version.");
    } catch {
      say("Couldn't check for updates. Check your connection and try again.");
    }
    setChecking(false);
  }

  return (
    <div className="page" data-scroll>
      <BackHeader title="Settings" big />
      <div className="who">
        <span className="avatar large" aria-hidden="true">{profile?.initials ?? "…"}</span>
        <span className="song-text">
          <strong>{profile?.name ?? "Signed in"}</strong>
          <span>{profile?.email}</span>
        </span>
      </div>

      <Section title="Library">
        <Segments label="Whose music to show" options={SCOPES} value={library.scope} onChange={library.setScope} />
        <p className="note">
          {library.scope === "mine" ? "Shows what you've added." : "Shows everything saved to TorBox at home."} That's{" "}
          {count(albums.length - books, "album")} and {count(books, "audiobook")}. Likes, playlists and listening always stay your own.
        </p>
      </Section>

      <Section title="Colour">
        <div className="swatches" role="group" aria-label="Colour">
          {(Object.keys(ACCENTS) as Accent[]).map((name) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={name === accent}
              style={{ background: ACCENTS[name] }}
              onClick={() => {
                tap();
                setAccent(name);
              }}
            />
          ))}
        </div>
      </Section>

      <Section title="This phone">
        <div className="lines">
          <Row
            icon={<PhoneIcon />}
            title="Saved music"
            value={files.length ? sizeOf(files.reduce((sum, file) => sum + file.bytes, 0)) : "None"}
            arrow
            onClick={() => nav.go({ page: "saved" })}
          />
          {update.release ? (
            <Row
              icon={<RefreshIcon />}
              title={update.getting ? "Fetching…" : `Get Sone ${update.release.version}`}
              detail={update.release.notes}
              disabled={update.getting}
              onClick={() => void update.get()}
            />
          ) : (
            <Row icon={<RefreshIcon />} title={checking ? "Checking…" : "Check for updates"} value={update.version} disabled={checking} onClick={() => void check()} />
          )}
        </div>
      </Section>

      <Section title="Account">
        <div className="lines">
          <Row
            title={leaving ? "Tap again to sign out" : "Sign out"}
            detail={leaving ? "Saved music stays on this phone." : undefined}
            danger={leaving}
            onClick={() => (leaving ? signOut() : setLeaving(true))}
          />
        </div>
      </Section>
    </div>
  );
}
