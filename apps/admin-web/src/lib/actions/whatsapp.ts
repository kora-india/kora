"use server";

import { prisma } from "@schoolos/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionErrorMessage } from "@/lib/action-errors";
import { logActivity } from "@/lib/activity";
import { isError, requireSchoolAdmin } from "@/lib/auth-guard";
import { WHATSAPP_TEMPLATES } from "@/lib/whatsapp/templates";

const SettingsSchema = z
  .object({
    waReceipts: z.boolean(),
    waDueReminders: z.boolean(),
    waOverdueReminders: z.boolean(),
    waAbsenceAlerts: z.boolean(),
  })
  .strict();

const LABELS = {
  waReceipts: WHATSAPP_TEMPLATES.FEE_RECEIPT.label,
  waDueReminders: WHATSAPP_TEMPLATES.FEE_DUE.label,
  waOverdueReminders: WHATSAPP_TEMPLATES.FEE_OVERDUE.label,
  waAbsenceAlerts: WHATSAPP_TEMPLATES.ABSENT.label,
} as const;

/** Which WhatsApp messages the school sends parents. School admins only. */
export async function updateWhatsAppSettings(data: unknown) {
  const user = await requireSchoolAdmin();
  if (isError(user)) return { error: "Unauthorized" };

  const parsed = SettingsSchema.safeParse(data);
  if (!parsed.success) return { error: "Invalid settings" };

  try {
    await prisma.school.update({
      where: { id: user.schoolId },
      data: parsed.data,
    });
    const on = (Object.keys(LABELS) as (keyof typeof LABELS)[])
      .filter((k) => parsed.data[k])
      .map((k) => LABELS[k].toLowerCase());
    await logActivity(user, {
      action: "settings.whatsapp",
      module: "settings",
      summary: on.length
        ? `WhatsApp messages to parents: ${on.join(", ")}`
        : "Turned off WhatsApp messages to parents",
      details: parsed.data,
    });
    revalidatePath("/settings/whatsapp");
    return { success: true };
  } catch (e) {
    return { error: actionErrorMessage(e) };
  }
}
