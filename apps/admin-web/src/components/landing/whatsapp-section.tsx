import Image from "next/image";
import { FileText } from "lucide-react";
import { WHATSAPP_TEMPLATES } from "@/lib/whatsapp/templates";

/**
 * What a parent receives, drawn from the templates Meta approved, so this
 * page can't promise wording or timing the app doesn't send. The sample
 * names no real school.
 */
const SCHOOL = "Your School";
const STUDENT = "Priya Sharma";
const DATE = "10 Jun 2026";
const RECEIPT = "RCP-2026-00042";

const SAMPLES = [
  {
    template: WHATSAPP_TEMPLATES.FEE_RECEIPT,
    params: ["1,500", STUDENT, SCHOOL, DATE, RECEIPT],
    file: `Receipt-${RECEIPT}.pdf`,
  },
  {
    template: WHATSAPP_TEMPLATES.ABSENT,
    params: [SCHOOL, STUDENT, DATE],
    file: null,
  },
];

/** A template filled in, with WhatsApp's *bold* marks as bold text. */
function MessageBody({
  body,
  params,
}: Readonly<{ body: string; params: string[] }>) {
  const text = body.replace(
    /\{\{(\d+)\}\}/g,
    (_, n: string) => params[Number(n) - 1] ?? "",
  );
  return (
    <p className="whitespace-pre-line text-[0.9375rem] leading-relaxed text-slate-800">
      {text
        .split(/\*([^*\n]+)\*/)
        .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
    </p>
  );
}

export function WhatsAppSection() {
  return (
    <section
      id="whatsapp"
      aria-labelledby="whatsapp-heading"
      className="scroll-mt-20 bg-white pb-12 pt-8 sm:pb-16 sm:pt-12"
    >
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16 lg:px-8">
        <div>
          <h2
            id="whatsapp-heading"
            className="text-balance text-4xl font-extrabold tracking-[-0.025em] text-slate-950 sm:text-5xl"
          >
            Parents get receipts on{" "}
            <span className="text-violet-600">WhatsApp</span>
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-600">
            Record a payment and Kora sends the parent the receipt. Fee
            reminders and absence alerts go out on their own too. Parents have
            no app to install, and you choose which messages to turn on.
          </p>
          <dl className="mt-8 max-w-xl divide-y divide-violet-100 border-y border-violet-100">
            {Object.values(WHATSAPP_TEMPLATES).map(({ kind, label, when }) => (
              <div
                key={kind}
                className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[11.5rem_minmax(0,1fr)]"
              >
                <dt className="font-semibold text-slate-900">{label}</dt>
                <dd className="text-sm leading-relaxed text-slate-600 sm:pt-0.5">
                  {when}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 max-w-xl text-sm leading-relaxed text-slate-500">
            Messages come from Kora&apos;s WhatsApp number, &ldquo;Kora
            Schools&rdquo;, and name your school. A parent can reply STOP at any
            time.
          </p>
        </div>

        <div className="lg:order-first">
          <div className="rounded-3xl bg-violet-50/70 p-4 ring-1 ring-violet-100 sm:p-8">
            <p className="flex items-center gap-3 font-semibold text-slate-900">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white ring-1 ring-violet-100">
                <Image
                  src="/kora-icon.png"
                  alt=""
                  width={24}
                  height={24}
                  className="h-6 w-6 object-contain"
                />
              </span>
              Kora Schools
            </p>
            <ul className="mt-5 space-y-4">
              {SAMPLES.map(({ template, params, file }) => (
                <li
                  key={template.kind}
                  className="max-w-md rounded-2xl rounded-tl-md bg-white p-4 shadow-[0_10px_24px_-16px_rgba(76,29,149,0.45)]"
                >
                  {file && (
                    <p className="mb-3 flex items-center gap-3 rounded-xl bg-violet-50 px-3 py-2.5 text-sm font-medium text-slate-900">
                      <FileText
                        className="h-5 w-5 shrink-0 text-violet-600"
                        aria-hidden
                      />
                      <span className="min-w-0 break-words">{file}</span>
                    </p>
                  )}
                  <MessageBody body={template.body} params={params} />
                  <p className="mt-3 text-xs leading-relaxed text-slate-500">
                    {template.footer}
                  </p>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-4 text-xs text-slate-500">Sample messages</p>
        </div>
      </div>
    </section>
  );
}
