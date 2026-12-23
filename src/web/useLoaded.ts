import { useEffect, useState } from "react";
import { messageFrom, request } from "./useLibrary";

/** Loads something for as long as the component shows it. */
export function useLoaded<T>(url: string | null, problem: string) {
  const [state, setState] = useState<{ url: string; data?: T; error?: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let stale = false;
    request<T>(url).then(
      (data) => !stale && setState({ url, data }),
      (cause) => !stale && setState({ url, error: messageFrom(cause, problem) }),
    );
    return () => {
      stale = true;
    };
  }, [url, problem]);
  const current = state?.url === url ? state : null;
  return { data: current?.data, error: current?.error, loading: url !== null && !current };
}
