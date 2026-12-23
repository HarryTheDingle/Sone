import { useState } from "react";
import { useShared } from "./context";
import { RefreshIcon } from "./icons";
import { Round, tap } from "./ui";

/** Refresh and account, at the top of each tab. */
export function TabActions() {
  const { library, nav, profile } = useShared();
  return (
    <>
      <Round
        label={library.loading ? "Refreshing your library" : "Refresh your library"}
        className={library.loading ? "turning" : ""}
        disabled={library.loading}
        onClick={() => {
          tap();
          void library.reload(true);
        }}
      >
        <RefreshIcon />
      </Round>
      <button type="button" className="avatar" aria-label="Settings" onClick={() => nav.go({ page: "settings" })}>
        {profile?.initials ?? "…"}
      </button>
    </>
  );
}

/** Says when there's a newer version of the app. */
export function UpdateNotice() {
  const { update } = useShared();
  const [putOff, setPutOff] = useState<string | null>(null);
  const { release } = update;
  if (!release || putOff === release.version) return null;
  return (
    <aside className="update">
      <div>
        <h2>Sone {release.version} is ready</h2>
        <p>{release.notes}</p>
      </div>
      <div className="update-actions">
        <button type="button" className="capsule small" disabled={update.getting} onClick={() => void update.get()}>{update.getting ? "Fetching…" : "Get it"}</button>
        <button type="button" className="plain" onClick={() => setPutOff(release.version)}>Later</button>
      </div>
    </aside>
  );
}
