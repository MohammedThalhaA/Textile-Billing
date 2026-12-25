"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { initials } from "@/lib/format";
import { Form, Submit, Switch } from "@/ui/form";
import { changePassword, pinIn, signIn, wayBackIn } from "./actions";

export function PinForm({ staff }: { staff: { id: number; name: string }[] }) {
  const [who, setWho] = useState(staff[0].id);
  const pin = useRef<HTMLInputElement>(null);
  return (
    <Form action={pinIn} className="pin-form">
      <div className="people" role="radiogroup" aria-label="Who are you?" data-n={staff.length} data-many={staff.length > 4 ? "" : undefined}>
        {staff.map((s) => (
          <label key={s.id}>
            <input type="radio" name="who" value={s.id} checked={who === s.id} onChange={() => { setWho(s.id); pin.current?.focus(); }} />
            <span className="face">{initials(s.name)}</span><b>{s.name}</b>
          </label>
        ))}
      </div>
      <div className="pair">
        <div className="field" style={{ borderColor: "transparent" }}>
          <i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3" /></svg></i>
          <input ref={pin} type="password" name="pin" inputMode="numeric" maxLength={6} aria-label="PIN" placeholder="Your PIN" autoComplete="off" autoFocus />
          <Submit small icon="out">Open the shop</Submit>
        </div>
      </div>
    </Form>
  );
}

export const SignInForm = ({ first }: { first: boolean }) => (
  <Form action={signIn} className="signin">
    <label>Username or email<input name="username" autoComplete="username" autoCapitalize="none" autoFocus /></label>
    <label>Password<input type="password" name="password" autoComplete="current-password" /></label>
    <Switch name="trust" defaultChecked={first}>Staff may use their PIN on this device</Switch>
    <Submit icon="out">Sign in</Submit>
    <Link href="/login?forgot=1" className="link">Forgot the password?</Link>
  </Form>
);

export const Forgot = () => (
  <div className="signin forgot">
    <p><strong>Staff</strong>The owner or the manager gives you a new password or PIN in User Management.</p>
    <p><strong>Owner</strong>Open the shop with your PIN on a device of the shop, then write a new password in User Management.</p>
    <p><strong>No PIN either?</strong>Whoever set up this software can open a way back for you. The file README.md says how.</p>
    <Link href="/login?owner=1" className="btn btn-wide">Back to the sign-in</Link>
  </div>
);

/** Only while a RESET_CODE stands in the settings of the server */
export const WayBackForm = () => (
  <Form action={wayBackIn} className="signin">
    <label>Reset code<input type="password" name="code" autoComplete="off" autoFocus /></label>
    <label>Username of the owner<input name="username" autoComplete="username" autoCapitalize="none" /></label>
    <label>New password<input type="password" name="password" autoComplete="new-password" /></label>
    <label>New password once more<input type="password" name="again" autoComplete="new-password" /></label>
    <Submit icon="check">Save the password</Submit>
  </Form>
);

/** At the first sign-in with a password from somebody else, and whenever somebody wants a new one */
export const ChangeForm = ({ first, username }: { first: boolean; username: string | null }) => !username ? (
  <div className="signin forgot">
    <p><strong>You sign in with a PIN</strong>The owner or the manager gives you a new one in User Management.</p>
    <Link href="/" className="btn btn-wide">Back to the shop</Link>
  </div>
) : (
  <Form action={changePassword} className="signin">
    <input type="hidden" autoComplete="username" value={username} readOnly />
    {first ? null : <label>Current password<input type="password" name="current" autoComplete="current-password" autoFocus /></label>}
    <label>New password<input type="password" name="password" autoComplete="new-password" autoFocus={first} /></label>
    <label>New password once more<input type="password" name="again" autoComplete="new-password" /></label>
    <Submit icon="check">Save the password</Submit>
    {first ? null : <Link href="/" className="link">Keep the old one</Link>}
  </Form>
);
