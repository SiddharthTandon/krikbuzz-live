import { create } from "zustand";
import type { PublicUser } from "../../../shared/types";

interface AuthState {
  token: string | null;
  user: PublicUser | null;
  login(token: string, user: PublicUser): void;
  logout(): void;
}

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem("kb.auth") ?? "null") as { token: string; user: PublicUser } | null;
  } catch {
    return null;
  }
})();

export const useAuth = create<AuthState>((set) => ({
  token: saved?.token ?? null,
  user: saved?.user ?? null,
  login(token, user) {
    localStorage.setItem("kb.auth", JSON.stringify({ token, user }));
    set({ token, user });
  },
  logout() {
    localStorage.removeItem("kb.auth");
    set({ token: null, user: null });
  },
}));
