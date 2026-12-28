import { useState } from "react";
import { Logo } from "../web/Logo";

interface Props {
  onSignIn(email: string, password: string): Promise<string | null>;
}

export function SignIn({ onSignIn }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      <p>Sign in with your Lumen account.</p>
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
      </form>
      <p className="note">Use the same email and password you use in Lumen.</p>
    </main>
  );
}
