import { useCallback, useEffect, useState } from "react";
import { Logo } from "../web/Logo";
import { native } from "./native";

interface Props {
  onSignIn(email: string, password: string): Promise<string | null>;
  onSignInToken(token: string): Promise<string | null>;
}

export function SignIn({ onSignIn, onSignInToken }: Props) {
  const [mode, setMode] = useState<"password" | "qr">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{ code: string; link: string; qrcode: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const startQr = useCallback(async () => {
    setQrLoading(true);
    setError(null);
    setQr(null);
    try {
      const res = await native.request({ method: "POST", path: "/api/auth/qr/create", body: "{}" });
      const data = JSON.parse(res.body || "{}") as { code?: string; link?: string; qrcode?: string; error?: string };
      if (res.status !== 200 || !data.code || !data.link || !data.qrcode) {
        setError(data.error || "Couldn't create a Stremio QR code.");
        return;
      }
      setQr({ code: data.code, link: data.link, qrcode: data.qrcode });
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    } finally {
      setQrLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "qr") return;
    void startQr();
  }, [mode, startQr]);

  useEffect(() => {
    if (mode !== "qr" || !qr) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await native.request({
          method: "POST",
          path: "/api/auth/qr/poll",
          body: JSON.stringify({ code: qr.code }),
        });
        const data = JSON.parse(res.body || "{}") as { status?: string; token?: string; error?: string };
        if (!alive) return;
        if (res.status === 200 && data.status === "ok" && data.token) {
          const problem = await onSignInToken(data.token);
          if (problem && alive) {
            setError(problem);
            setQr(null);
          }
          return;
        }
        if (res.status >= 400) {
          setError(data.error || "That account isn't allowed on this Sone server.");
          setQr(null);
        }
      } catch {
        // Keep polling on transient network errors.
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [mode, qr, onSignInToken]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !password || busy) return;
    setBusy(true);
    setError(null);
    const problem = await onSignIn(trimmed, password);
    if (problem) setError(problem);
    setBusy(false);
  }

  return (
    <main className="sign-in">
      <Logo />
      <h1>Sone</h1>
      {mode === "password" ? (
        <>
          <p>Sign in with your Lumen / Stremio account.</p>
          <form className="sign-in-form" onSubmit={(e) => void submit(e)}>
            <input
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="Lumen email"
              aria-label="Lumen email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {error && <p className="problem" role="alert">{error}</p>}
            <button type="submit" className="capsule" disabled={busy || !email.trim() || !password}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <button
              type="button"
              className="capsule quiet"
              onClick={() => {
                setError(null);
                setMode("qr");
              }}
            >
              Sign in with Stremio QR
            </button>
          </form>
        </>
      ) : (
        <div className="sign-in-form">
          <p>Scan with another device or tap below to approve on Stremio.</p>
          {qrLoading && <p className="note">Generating QR code…</p>}
          {qr && (
            <>
              <div className="qr-frame">
                <img src={qr.qrcode} alt={`Stremio pairing QR code ${qr.code}`} width={190} height={190} />
              </div>
              <p className="qr-code">{qr.code}</p>
              <button type="button" className="capsule" onClick={() => void native.open({ url: qr.link })}>
                Open link.stremio.com
              </button>
              <p className="note">Waiting for approval…</p>
            </>
          )}
          {error && <p className="problem" role="alert">{error}</p>}
          <button type="button" className="capsule quiet small" onClick={() => void startQr()} disabled={qrLoading}>
            New code
          </button>
          <button
            type="button"
            className="capsule quiet small"
            onClick={() => {
              setError(null);
              setMode("password");
            }}
          >
            Use email &amp; password
          </button>
        </div>
      )}
    </main>
  );
}
