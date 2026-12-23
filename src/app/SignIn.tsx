import { Logo } from "../web/Logo";

export function SignIn({ onSignIn }: { onSignIn(): void }) {
  return (
    <main className="sign-in">
      <Logo />
      <h1>Sone</h1>
      <p>Your music and audiobooks, wherever you left them.</p>
      <button type="button" className="capsule" onClick={onSignIn}>Sign in</button>
      <p className="note">Use the same email as on the website. You'll be sent a code.</p>
    </main>
  );
}
