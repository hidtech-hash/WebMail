import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Wordmark from "@/components/Wordmark";
import { getCurrentSession } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getCurrentSession()) redirect("/mail");

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-brand-900 p-12 text-white lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-800/60"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-20 h-[28rem] w-[28rem] rounded-full bg-brand-950/60"
        />
        <div className="relative">
          <Wordmark tone="light" />
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold leading-tight">Your company mailbox, in one secure place.</h1>
          <p className="mt-4 text-brand-100">
            Sign in with your UK SERVICES email address and the password you already use for it.
          </p>
        </div>
        <p className="relative text-xs text-brand-300">© {new Date().getFullYear()} UK SERVICES</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <Wordmark />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-600">Use your company email address.</p>
          <div className="mt-8">
            <LoginForm />
          </div>
        </div>
      </section>
    </main>
  );
}
