import type { Metadata } from "next";
import { redirect } from "next/navigation";
import MailApp from "@/components/mail/MailApp";
import { getCurrentSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Mailbox" };
export const dynamic = "force-dynamic";

export default async function MailPage() {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  return <MailApp email={session.email} />;
}
