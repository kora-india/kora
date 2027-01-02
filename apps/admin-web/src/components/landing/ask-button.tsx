import Link from "next/link";
import { MessageCircleQuestion } from "lucide-react";

/** Stays in the corner of the home page, so a question is one tap away. */
export function AskButton() {
  return (
    <Link
      href="/demo"
      aria-label="Ask us a question"
      title="Ask us a question"
      className="fixed bottom-4 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-violet-600 text-white shadow-[0_14px_28px_-12px_rgba(15,23,42,0.55)] transition-colors hover:bg-violet-700 sm:bottom-6 sm:right-6"
    >
      <MessageCircleQuestion className="h-7 w-7" aria-hidden />
    </Link>
  );
}
