import { WHATSAPP_CHAT_LINK } from "./landing-content";
import { WhatsAppIcon } from "./whatsapp-icon";

/** Stays in the corner of the home page, so a question is one tap away. */
export function WhatsAppChatButton() {
  return (
    <a
      href={WHATSAPP_CHAT_LINK}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      title="Chat with us on WhatsApp"
      className="fixed bottom-4 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#128c7e] text-white shadow-[0_14px_28px_-12px_rgba(15,23,42,0.55)] transition-colors hover:bg-[#0e7468] sm:bottom-6 sm:right-6"
    >
      <WhatsAppIcon className="h-7 w-7" />
    </a>
  );
}
