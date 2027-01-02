import { prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import type { FeeReceiptData } from "@/lib/actions/fee-allocator";
import {
  receiptPdfFileName,
  renderReceiptPdf,
} from "@/lib/receipts/receipt-pdf";
import {
  uploadMedia,
  type WhatsAppConfig,
  type WhatsAppDocument,
} from "./client";

const logger = createLogger("whatsapp");

/** The payment a receipt message is about; its key is "receipt:<id>". */
export function receiptPaymentId(dedupeKey: string): string | null {
  return dedupeKey.startsWith("receipt:")
    ? dedupeKey.slice("receipt:".length) || null
    : null;
}

/**
 * Makes a receipt message's PDF and uploads it to Meta. It's drawn from the
 * receipt saved when the payment was recorded, so it matches what the school
 * printed. Returns null when there's no saved receipt or anything fails;
 * the caller then sends the text receipt instead. Never throws.
 */
export async function receiptDocument(
  config: WhatsAppConfig,
  message: { id: string; schoolId: string; dedupeKey: string },
): Promise<WhatsAppDocument | null> {
  const paymentId = receiptPaymentId(message.dedupeKey);
  if (!paymentId) return null;
  try {
    const payment = await prisma.paymentTransaction.findFirst({
      where: { id: paymentId, schoolId: message.schoolId },
      select: { receiptNo: true, receiptSnapshot: true },
    });
    if (!payment?.receiptSnapshot) return null;
    const bytes = await renderReceiptPdf(
      payment.receiptSnapshot as unknown as FeeReceiptData,
    );
    const filename = receiptPdfFileName(payment.receiptNo);
    const upload = await uploadMedia(config, {
      bytes,
      filename,
      type: "application/pdf",
    });
    if (upload.ok) return { id: upload.id, filename };
    logger.warn(
      { messageId: message.id, error: upload.error },
      "Couldn't upload the receipt PDF; sending the text receipt",
    );
  } catch (e) {
    logger.warn(
      { err: e, messageId: message.id },
      "Couldn't make the receipt PDF; sending the text receipt",
    );
  }
  return null;
}
