"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  BarChart3,
  History,
  Loader2,
  FileText,
  MessageCircle,
} from "lucide-react";
import { cn } from "@schoolos/utils";
import { SettingsCard } from "@/components/settings/settings-card";
import { useConfirmAction } from "@/components/ui/confirm-provider";
import { updateWhatsAppSettings } from "@/lib/actions/whatsapp";
import type {
  WhatsAppLogRow,
  WhatsAppOverview,
  WhatsAppSettings,
} from "@/lib/whatsapp/overview";
import {
  SAMPLE_SCHOOL,
  WHATSAPP_TEMPLATES,
  renderTemplate,
  type WhatsAppTemplate,
} from "@/lib/whatsapp/templates";

const ROWS: { key: keyof WhatsAppSettings; template: WhatsAppTemplate }[] = [
  { key: "waReceipts", template: WHATSAPP_TEMPLATES.FEE_RECEIPT },
  { key: "waDueReminders", template: WHATSAPP_TEMPLATES.FEE_DUE },
  { key: "waOverdueReminders", template: WHATSAPP_TEMPLATES.FEE_OVERDUE },
  { key: "waAbsenceAlerts", template: WHATSAPP_TEMPLATES.ABSENT },
];

const STATUS: Record<
  WhatsAppLogRow["status"],
  { label: string; className: string }
> = {
  QUEUED: { label: "Waiting", className: "bg-slate-100 text-slate-700" },
  SENDING: { label: "Sending", className: "bg-slate-100 text-slate-700" },
  SENT: { label: "Sent", className: "bg-sky-50 text-sky-700" },
  DELIVERED: {
    label: "Delivered",
    className: "bg-emerald-50 text-emerald-700",
  },
  READ: { label: "Read", className: "bg-emerald-50 text-emerald-700" },
  FAILED: { label: "Failed", className: "bg-red-50 text-red-700" },
  SKIPPED: { label: "Not sent", className: "bg-amber-50 text-amber-800" },
};

function Switch({
  checked,
  onChange,
  label,
}: Readonly<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}>) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer items-center">
      <input
        type="checkbox"
        className="peer sr-only"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="h-6 w-11 rounded-full bg-muted-foreground/30 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:bg-violet-600 peer-checked:after:translate-x-full peer-focus-visible:ring-2 peer-focus-visible:ring-violet-500" />
    </label>
  );
}

/** A message as it looks on the parent's phone. */
function Bubble({
  text,
  footer,
  document,
}: Readonly<{ text: string; footer: string; document?: string }>) {
  return (
    <div className="max-w-md rounded-xl rounded-tl-sm bg-[#e7fbe6] px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 shadow-sm dark:bg-emerald-950/40 dark:text-emerald-50">
      {document && (
        <p className="mb-2 flex items-center gap-2 rounded-lg bg-white/70 px-2.5 py-2 text-xs font-medium dark:bg-emerald-900/40">
          <FileText className="size-4 shrink-0" aria-hidden />
          {document}
        </p>
      )}
      <p className="whitespace-pre-line">{text}</p>
      <p className="mt-1.5 text-xs text-slate-500 dark:text-emerald-200/70">
        {footer}
      </p>
    </div>
  );
}

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export function WhatsAppSettingsContent({
  overview,
  schoolName,
}: Readonly<{ overview: WhatsAppOverview; schoolName: string }>) {
  const router = useRouter();
  const confirm = useConfirmAction();
  const [settings, setSettings] = useState(overview.settings);
  const [saving, setSaving] = useState(false);
  const changed = ROWS.some(
    ({ key }) => settings[key] !== overview.settings[key],
  );

  const save = async () => {
    const turningOn = ROWS.filter(
      ({ key }) => settings[key] && !overview.settings[key],
    );
    const ok = await confirm({
      title: "Save WhatsApp messages?",
      description: turningOn.length
        ? "Parents start getting these from the WhatsApp number “Kora Schools”. Tell them first, through a notice or the class group, so they don't mistake it for spam."
        : "Parents stop getting the messages you turned off.",
      confirmLabel: "Save",
      variant: "default",
      details: ROWS.map(({ key, template }) => ({
        label: template.label,
        value: settings[key] ? "On" : "Off",
      })),
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await updateWhatsAppSettings(settings);
      if ("error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("WhatsApp settings saved");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {!overview.connected && (
        <div
          role="status"
          className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            Kora&apos;s WhatsApp number isn&apos;t connected yet. You can choose
            your messages now; they start going out once it is.
          </p>
        </div>
      )}

      <SettingsCard
        icon={MessageCircle}
        title="Messages to parents"
        description="Sent on WhatsApp from “Kora Schools”, with your school's name at the start of every message. Parents can reply STOP at any time."
        action={
          <button
            type="button"
            onClick={save}
            disabled={!changed || saving}
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Save changes
          </button>
        }
      >
        <ul className="divide-y">
          {ROWS.map(({ key, template }) => (
            <li
              key={key}
              className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-8"
            >
              <div className="min-w-0 space-y-3">
                <div>
                  <p className="font-medium">{template.label}</p>
                  <p className="text-sm text-muted-foreground">
                    {template.when}
                  </p>
                </div>
                <Bubble
                  text={renderTemplate(
                    template,
                    template.example.map((v) =>
                      v === SAMPLE_SCHOOL ? schoolName : v,
                    ),
                  )}
                  footer={template.footer}
                  document={
                    template.document
                      ? `Receipt-${template.example[4] ?? "RCP"}.pdf`
                      : undefined
                  }
                />
              </div>
              <Switch
                label={template.label}
                checked={settings[key]}
                onChange={(v) => setSettings((s) => ({ ...s, [key]: v }))}
              />
            </li>
          ))}
        </ul>
      </SettingsCard>

      <SettingsCard
        icon={BarChart3}
        title="This month"
        description="Messages to your school's parents since the 1st."
      >
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            { label: "Sent", value: overview.month.total },
            { label: "Delivered", value: overview.month.delivered },
            { label: "Failed", value: overview.month.failed },
            { label: "Not sent", value: overview.month.skipped },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border bg-muted/30 p-4">
              <dt className="text-sm text-muted-foreground">{s.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {s.value.toLocaleString("en-IN")}
              </dd>
            </div>
          ))}
        </dl>
      </SettingsCard>

      <SettingsCard
        icon={History}
        title="Recent messages"
        description="The last 50. “Not sent” usually means a wrong phone number or a parent who replied STOP."
      >
        {overview.recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        ) : (
          <ul className="divide-y">
            {overview.recent.map((m) => (
              <li key={m.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-medium">
                    {WHATSAPP_TEMPLATES[m.kind].label.replace(/s$/, "")}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {m.to}
                  </span>
                  <span className="text-muted-foreground">
                    {dateTime(m.createdAt)}
                  </span>
                  <span
                    className={cn(
                      "ml-auto rounded-full px-2 py-0.5 text-xs font-medium",
                      STATUS[m.status].className,
                    )}
                  >
                    {STATUS[m.status].label}
                  </span>
                </div>
                <p className="whitespace-pre-line text-sm text-muted-foreground">
                  {m.text}
                </p>
                {m.error &&
                  (m.status === "FAILED" || m.status === "SKIPPED") && (
                    <p className="text-xs text-red-700 dark:text-red-400">
                      {m.error}
                    </p>
                  )}
                {m.error && m.status === "QUEUED" && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {m.error}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
    </div>
  );
}
