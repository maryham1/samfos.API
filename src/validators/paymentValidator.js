import { z } from "zod";

// ============================================================
// REUSABLE SCHEMAS
// ============================================================

const paymentReferenceParams = z.object({
  reference: z
    .string()
    .trim()
    .min(1, "Payment reference is required")
    .max(200, "Invalid payment reference"),
});

// ============================================================
// INITIALIZE PAYMENT
// ============================================================

export const initializePaymentSchema = z.object({
  body: z.object({
    orderId: z.string().uuid("Invalid order ID"),

    paymentMethod: z.enum(["CARD", "BANK_TRANSFER"]),
  }),
});

// ============================================================
// VERIFY PAYMENT
// ============================================================

export const verifyPaymentSchema = z.object({
  params: paymentReferenceParams,
});

// ============================================================
// REFUND PAYMENT
// ============================================================

export const refundPaymentSchema = z.object({
  params: paymentReferenceParams,

  body: z.object({
    reason: z
      .string()
      .trim()
      .min(3, "Refund reason must contain at least 3 characters")
      .max(500, "Refund reason cannot exceed 500 characters"),
  }),
});
