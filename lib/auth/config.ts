import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { getDb } from "../db/client";
import { clientIp, consumeRateLimit } from "../security/rate-limit";
import { verifyPassword } from "./password";

declare module "next-auth" {
  interface Session {
    user: { id: string; sessionVersion: number } & DefaultSession["user"];
  }
  interface User {
    sessionVersion?: number;
  }
}

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(200),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 14 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;
        const window = 15 * 60_000;
        if (
          !consumeRateLimit(`login:${clientIp(request.headers)}:${email}`, 10, window) ||
          !consumeRateLimit(`login:${email}`, 50, window)
        ) {
          return null;
        }
        const user = await getDb().user.findUnique({ where: { email } });
        if (!(await verifyPassword(password, user?.passwordHash))) return null;
        return { id: user!.id, email: user!.email, name: user!.name, sessionVersion: user!.sessionVersion };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id;
        token.sv = user.sessionVersion ?? 0;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.uid as string;
      session.user.sessionVersion = (token.sv as number) ?? 0;
      return session;
    },
  },
});
