import express from "express";

import {
  initializePayment,
  verifyPayment,
  paystackWebhook,
  refundPayment,
} from "../controllers/paymentController.js";

import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";
import { validate } from "../middleware/validate.js";

import {
  initializePaymentSchema,
  verifyPaymentSchema,
  refundPaymentSchema,
} from "../validators/paymentValidator.js";

const router = express.Router();

// ============================================================
// PUBLIC / CUSTOMER PAYMENT ROUTES
// ============================================================

// Initialize Paystack payment
router.post(
  "/initialize",
  validate(initializePaymentSchema),
  initializePayment,
);

// Verify payment
router.get("/verify/:reference", validate(verifyPaymentSchema), verifyPayment);

// ============================================================
// PAYSTACK WEBHOOK
// ============================================================

// Paystack sends payment events to this endpoint
router.post("/webhook", paystackWebhook);

// ============================================================
// ADMIN ROUTES
// ============================================================

// Refund payment
// Only SUPER_ADMIN can initiate a refund
router.post(
  "/admin/:reference/refund",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN"),
  validate(refundPaymentSchema),
  refundPayment,
);

export default router;
