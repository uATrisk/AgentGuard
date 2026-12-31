"use client";
import { useCallback, useState } from "react";
import { type Data } from "./api";
import { Login } from "./Login";
import { Landing } from "./Landing";
import { Console } from "./Console";
export default function Page() {
  const [home, showHome] = useState(true);
  const [session, set] = useState<{ token: string; data: Data } | null>(null);
  const exit = useCallback(() => set(null), []);
  if (home) return <Landing signIn={() => showHome(false)} />;
  return session ? (
    <Console token={session.token} initial={session.data} exit={exit} />
  ) : (
    <Login
      back={() => showHome(true)}
      enter={(token, data) => set({ token, data })}
    />
  );
}
