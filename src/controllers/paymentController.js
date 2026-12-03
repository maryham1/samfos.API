import axios from "axios";
import crypto from "crypto";

import { prisma } from "../config/db.js";

import {
  sendPaymentSuccessfulEmail,
  sendOwnerNewPaidOrderEmail,
  sendRefundCompletedEmail,
} from "../config/resend.js";

// ============================================================
// PAYSTACK CONFIGURATION
// ============================================================

const PAYSTACK_BASE_URL = "https://api.paystack.co";

const getPaystackHeaders = () => ({
  Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
  "Content-Type": "application/json",
});

const isPaystackConfigured = () => Boolean(process.env.PAYSTACK_SECRET_KEY);

// ============================================================
// GENERATE PAYMENT REFERENCE
// ============================================================

const generatePaymentReference = () => {
  const random = crypto.randomBytes(6).toString("hex").toUpperCase();

  return `SAM-PAY-${Date.now()}-${random}`;
};

// ============================================================
// VALIDATE PAYSTACK PAYMENT
// ============================================================

const validatePaystackPayment = (payment, paystackData) => {
  if (!paystackData || paystackData.status !== "success") {
    throw new Error("PAYMENT_NOT_SUCCESSFUL");
  }

  if (paystackData.reference !== payment.reference) {
    throw new Error("PAYMENT_REFERENCE_MISMATCH");
  }

  const expectedAmountInKobo = Math.round(Number(payment.amount) * 100);

  if (Number(paystackData.amount) !== expectedAmountInKobo) {
    throw new Error("PAYMENT_AMOUNT_MISMATCH");
  }

  if (paystackData.currency && paystackData.currency !== payment.currency) {
    throw new Error("PAYMENT_CURRENCY_MISMATCH");
  }
};

// ============================================================
// GET COMPLETE ORDER
// ============================================================

const getProcessedOrder = async (orderId) => {
  return prisma.order.findUnique({
    where: { orderId },

    include: {
      items: {
        include: {
          product: true,
        },
      },

      payments: true,

      statusHistory: {
        orderBy: {
          createdAt: "asc",
        },
      },
    },
  });
};

// ============================================================
// PROCESS SUCCESSFUL PAYMENT
// ============================================================
//
// Called by:
// 1. Customer payment verification.
// 2. Optional Paystack webhook.
//
// Responsibilities:
// - Validate Paystack transaction.
// - Prevent duplicate processing.
// - Deduct product stock.
// - Record inventory movements.
// - Update payment and order.
// - Send buyer confirmation email.
// - Notify website owner of the new paid order.
//
// ============================================================

const processSuccessfulPayment = async (reference, paystackData) => {
  const payment = await prisma.payment.findUnique({
    where: { reference },

    include: {
      order: true,
    },
  });

  if (!payment) {
    throw new Error("PAYMENT_RECORD_NOT_FOUND");
  }

  if (payment.status === "SUCCESS") {
    return {
      alreadyProcessed: true,
      processing: false,
      order: await getProcessedOrder(payment.orderId),
    };
  }

  if (payment.status === "PROCESSING") {
    return {
      alreadyProcessed: false,
      processing: true,
      order: payment.order,
    };
  }

  if (payment.status !== "PENDING") {
    throw new Error("PAYMENT_NOT_PROCESSABLE");
  }

  // Verify the actual Paystack response.
  validatePaystackPayment(payment, paystackData);

  // Atomically claim this payment.
  const claim = await prisma.payment.updateMany({
    where: {
      id: payment.id,
      status: "PENDING",
    },

    data: {
      status: "PROCESSING",
    },
  });

  if (claim.count !== 1) {
    const latestPayment = await prisma.payment.findUnique({
      where: { id: payment.id },

      include: {
        order: true,
      },
    });

    if (latestPayment?.status === "SUCCESS") {
      return {
        alreadyProcessed: true,
        processing: false,
        order: await getProcessedOrder(latestPayment.orderId),
      };
    }

    return {
      alreadyProcessed: false,
      processing: true,
      order: latestPayment?.order || payment.order,
    };
  }

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const currentPayment = await tx.payment.findUnique({
          where: {
            id: payment.id,
          },
        });

        if (!currentPayment) {
          throw new Error("PAYMENT_RECORD_NOT_FOUND");
        }

        if (currentPayment.status !== "PROCESSING") {
          throw new Error("PAYMENT_PROCESSING_STATE_INVALID");
        }

        const order = await tx.order.findUnique({
          where: {
            orderId: currentPayment.orderId,
          },

          include: {
            items: true,
          },
        });

        if (!order) {
          throw new Error("ORDER_NOT_FOUND");
        }

        if (order.orderStatus === "CANCELLED") {
          throw new Error("ORDER_CANCELLED");
        }

        if (order.paymentStatus === "SUCCESS") {
          throw new Error("ORDER_ALREADY_PAID");
        }

        // ------------------------------------------------------
        // DEDUCT PRODUCT STOCK
        // ------------------------------------------------------

        for (const item of order.items) {
          const stockUpdate = await tx.product.updateMany({
            where: {
              productId: item.productId,

              stockQuantity: {
                gte: item.quantity,
              },
            },

            data: {
              stockQuantity: {
                decrement: item.quantity,
              },
            },
          });

          if (stockUpdate.count !== 1) {
            throw new Error(`INSUFFICIENT_STOCK:${item.productId}`);
          }

          const updatedProduct = await tx.product.findUnique({
            where: {
              productId: item.productId,
            },

            select: {
              stockQuantity: true,
            },
          });

          if (!updatedProduct) {
            throw new Error("PRODUCT_NOT_FOUND");
          }

          await tx.product.update({
            where: {
              productId: item.productId,
            },

            data: {
              availability:
                updatedProduct.stockQuantity > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
            },
          });

          await tx.inventoryMovement.create({
            data: {
              productId: item.productId,
              type: "SALE",
              quantity: -item.quantity,
              reason: `Sold through order ${order.orderNumber}`,
            },
          });
        }

        // ------------------------------------------------------
        // UPDATE PAYMENT
        // ------------------------------------------------------

        const updatedPayment = await tx.payment.update({
          where: {
            id: currentPayment.id,
          },

          data: {
            status: "SUCCESS",

            paidAt: paystackData.paid_at
              ? new Date(paystackData.paid_at)
              : new Date(),
          },
        });

        // ------------------------------------------------------
        // UPDATE ORDER
        // ------------------------------------------------------

        const updatedOrder = await tx.order.update({
          where: {
            orderId: order.orderId,
          },

          data: {
            paymentStatus: "SUCCESS",
            orderStatus: "PAID",
          },
        });

        // ------------------------------------------------------
        // ORDER STATUS HISTORY
        // ------------------------------------------------------

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.orderId,
            status: "PAID",
            note: "Payment successfully verified through Paystack",
          },
        });

        return {
          alreadyProcessed: false,
          processing: false,
          payment: updatedPayment,
          order: updatedOrder,
        };
      },
      {
        maxWait: 10000,
        timeout: 30000,
      },
    );

    // --------------------------------------------------------
    // FETCH COMPLETE ORDER
    // --------------------------------------------------------

    const completedOrder = await getProcessedOrder(result.order.orderId);

    // --------------------------------------------------------
    // SEND PAYMENT CONFIRMATION TO BUYER
    // --------------------------------------------------------

    try {
      await sendPaymentSuccessfulEmail(completedOrder);

      console.log(
        `Payment confirmation email sent to ${completedOrder.customerEmail}`,
      );
    } catch (emailError) {
      console.error(
        "Buyer payment confirmation email failed:",
        emailError.response?.body || emailError.message,
      );
    }

    // --------------------------------------------------------
    // NOTIFY WEBSITE OWNER OF NEW PAID ORDER
    // --------------------------------------------------------

    try {
      await sendOwnerNewPaidOrderEmail(completedOrder, result.payment);

      console.log(
        `New paid order notification sent to ${process.env.CONTACT_EMAIL}`,
      );
    } catch (emailError) {
      console.error(
        "Owner paid order notification failed:",
        emailError.response?.body || emailError.message,
      );
    }

    result.order = completedOrder;

    return result;
  } catch (error) {
    // The database transaction rolls back stock and order changes.
    //
    // Do not mark a Paystack-confirmed transaction as FAILED.
    // Leave it in PROCESSING for manual reconciliation when the
    // payment was received but the order could not be completed.

    const requiresManualReview =
      error.message?.startsWith("INSUFFICIENT_STOCK:") ||
      error.message === "ORDER_CANCELLED" ||
      error.message === "ORDER_ALREADY_PAID";

    if (!requiresManualReview) {
      // A normal database error can be retried by verification.
      try {
        await prisma.payment.updateMany({
          where: {
            id: payment.id,
            status: "PROCESSING",
          },

          data: {
            status: "PENDING",
          },
        });
      } catch (updateError) {
        console.error("Unable to restore payment state:", updateError);
      }
    }

    throw error;
  }
};

// ============================================================
// INITIALIZE PAYMENT
// ============================================================

export const initializePayment = async (req, res) => {
  let payment;

  try {
    const { orderId, paymentMethod } = req.body;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required",
      });
    }

    if (!["CARD", "BANK_TRANSFER"].includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Select a valid payment method",
      });
    }

    if (!isPaystackConfigured()) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured",
      });
    }

    // --------------------------------------------------------
    // GET ORDER
    // --------------------------------------------------------

    const order = await prisma.order.findUnique({
      where: {
        orderId,
      },

      include: {
        payments: {
          where: {
            status: {
              in: ["SUCCESS", "PROCESSING"],
            },
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (order.orderStatus === "CANCELLED") {
      return res.status(400).json({
        success: false,
        message: "Payment cannot be made for a cancelled order",
      });
    }

    if (
      order.paymentStatus === "SUCCESS" ||
      order.payments.some((item) => item.status === "SUCCESS")
    ) {
      return res.status(409).json({
        success: false,
        message: "This order has already been paid",
      });
    }

    if (order.payments.some((item) => item.status === "PROCESSING")) {
      return res.status(409).json({
        success: false,
        message: "A payment for this order is currently being processed",
      });
    }

    // --------------------------------------------------------
    // VALIDATE AMOUNT
    // --------------------------------------------------------

    const amount = Number(order.totalAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Order has an invalid payment amount",
      });
    }

    const amountInKobo = Math.round(amount * 100);

    // --------------------------------------------------------
    // CREATE LOCAL PAYMENT
    // --------------------------------------------------------

    const reference = generatePaymentReference();

    payment = await prisma.payment.create({
      data: {
        orderId: order.orderId,
        provider: "PAYSTACK",
        reference,
        amount: order.totalAmount,
        currency: "NGN",
        status: "PENDING",
        paymentMethod,
      },
    });

    // ========================================================
    // CARD PAYMENT
    // ========================================================

    if (paymentMethod === "CARD") {
      const response = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,

        {
          email: order.customerEmail,
          amount: amountInKobo,
          reference,
          currency: "NGN",

          channels: ["card"],

          callback_url: process.env.PAYSTACK_CALLBACK_URL,

          metadata: {
            orderId: order.orderId,
            orderNumber: order.orderNumber,
            paymentMethod: "CARD",
          },
        },

        {
          headers: getPaystackHeaders(),
          timeout: 15000,
        },
      );

      const transactionData = response.data?.data;

      if (
        !response.data?.status ||
        !transactionData?.authorization_url ||
        !transactionData?.access_code
      ) {
        throw new Error(
          response.data?.message || "PAYSTACK_CARD_INITIALIZATION_FAILED",
        );
      }

      // Use Paystack's returned reference when available.
      const paystackReference = transactionData.reference || reference;

      if (paystackReference !== reference) {
        await prisma.payment.update({
          where: {
            id: payment.id,
          },

          data: {
            reference: paystackReference,
          },
        });
      }

      return res.status(200).json({
        success: true,
        message: "Card payment initialized successfully",

        payment: {
          reference: paystackReference,
          paymentMethod: "CARD",
          authorizationUrl: transactionData.authorization_url,
          accessCode: transactionData.access_code,
          status: "PENDING",
        },
      });
    }

    // ========================================================
    // BANK TRANSFER PAYMENT
    // ========================================================

    if (paymentMethod === "BANK_TRANSFER") {
      // Temporary account valid for 24 hours.
      // This matches the intended checkout experience.
      const accountExpiresAt = new Date(
        Date.now() + 24 * 60 * 60 * 1000,
      ).toISOString();

      const response = await axios.post(
        `${PAYSTACK_BASE_URL}/charge`,

        {
          email: order.customerEmail,
          amount: amountInKobo,
          reference,
          currency: "NGN",

          bank_transfer: {
            account_expires_at: accountExpiresAt,
          },

          metadata: {
            orderId: order.orderId,
            orderNumber: order.orderNumber,
            paymentMethod: "BANK_TRANSFER",
          },
        },

        {
          headers: getPaystackHeaders(),
          timeout: 15000,
        },
      );

      const transferData = response.data?.data;

      if (!response.data?.status || !transferData) {
        throw new Error(
          response.data?.message || "PAYSTACK_TRANSFER_INITIALIZATION_FAILED",
        );
      }

      if (
        transferData.status !== "pending_bank_transfer" ||
        !transferData.reference ||
        !transferData.account_number ||
        !transferData.bank?.name
      ) {
        throw new Error(
          "Paystack did not return the expected bank transfer details",
        );
      }

      // ------------------------------------------------------
      // SAVE PAYSTACK TRANSFER DETAILS
      // ------------------------------------------------------

      const updatedPayment = await prisma.payment.update({
        where: {
          id: payment.id,
        },

        data: {
          reference: transferData.reference,
          bankName: transferData.bank.name,
          accountName: transferData.account_name || null,
          accountNumber: transferData.account_number,

          accountExpiresAt: transferData.account_expires_at
            ? new Date(transferData.account_expires_at)
            : new Date(accountExpiresAt),
        },
      });

      return res.status(200).json({
        success: true,
        message: "Bank transfer initialized successfully",

        payment: {
          reference: updatedPayment.reference,
          paymentMethod: "BANK_TRANSFER",
          status: "PENDING",

          amount: Number(updatedPayment.amount),
          currency: updatedPayment.currency,

          bankName: updatedPayment.bankName,
          accountName: updatedPayment.accountName,
          accountNumber: updatedPayment.accountNumber,

          accountExpiresAt:
            updatedPayment.accountExpiresAt?.toISOString() || null,

          displayText:
            transferData.display_text ||
            "Please make a transfer to the account specified.",
        },
      });
    }
  } catch (error) {
    console.error(
      "Initialize payment error:",
      error.response?.data || error.message,
    );

    // Do not mark a payment failed if Paystack may have created
    // a charge but our connection timed out. Leave it pending
    // for reconciliation rather than creating a false failure.

    if (payment?.id && !error.response) {
      console.warn(
        `Payment initialization needs reconciliation: ${payment.reference}`,
      );
    } else if (payment?.id) {
      await prisma.payment.updateMany({
        where: {
          id: payment.id,
          status: "PENDING",
        },

        data: {
          status: "FAILED",
        },
      });
    }

    return res.status(502).json({
      success: false,

      message:
        error.response?.data?.message ||
        error.message ||
        "Unable to initialize payment with Paystack",
    });
  }
};

// ============================================================
// VERIFY PAYMENT
// ============================================================

export const verifyPayment = async (req, res) => {
  try {
    const { reference } = req.params;

    if (!reference) {
      return res.status(400).json({
        success: false,
        message: "Payment reference is required",
      });
    }

    if (!isPaystackConfigured()) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured",
      });
    }

    // --------------------------------------------------------
    // FIND LOCAL PAYMENT
    // --------------------------------------------------------

    const localPayment = await prisma.payment.findUnique({
      where: {
        reference,
      },

      include: {
        order: true,
      },
    });

    if (!localPayment) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
    }

    // --------------------------------------------------------
    // ALREADY SUCCESSFUL
    // --------------------------------------------------------

    if (localPayment.status === "SUCCESS") {
      return res.status(200).json({
        success: true,
        paymentStatus: "SUCCESS",
        message: "Payment already verified",
        order: await getProcessedOrder(localPayment.orderId),
      });
    }

    // --------------------------------------------------------
    // CURRENTLY PROCESSING
    // --------------------------------------------------------

    if (localPayment.status === "PROCESSING") {
      return res.status(202).json({
        success: true,
        processing: true,
        paymentStatus: "PROCESSING",
        message: "Payment is currently being processed",
      });
    }

    if (localPayment.status === "FAILED") {
      return res.status(400).json({
        success: false,
        paymentStatus: "FAILED",
        message: "This payment has failed. Please initiate a new payment.",
      });
    }

    // --------------------------------------------------------
    // VERIFY WITH PAYSTACK
    // --------------------------------------------------------

    let response;

    if (localPayment.paymentMethod === "BANK_TRANSFER") {
      // Check the pending Paystack bank-transfer charge.
      response = await axios.get(
        `${PAYSTACK_BASE_URL}/charge/${encodeURIComponent(reference)}`,

        {
          headers: getPaystackHeaders(),
          timeout: 15000,
        },
      );
    } else {
      // Verify card transaction.
      response = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,

        {
          headers: getPaystackHeaders(),
          timeout: 15000,
        },
      );
    }

    const paystackData = response.data?.data;

    if (!response.data?.status || !paystackData) {
      return res.status(502).json({
        success: false,
        message: "Unable to retrieve payment status from Paystack",
      });
    }

    // --------------------------------------------------------
    // PENDING PAYMENT
    // --------------------------------------------------------

    if (
      [
        "pending",
        "pending_bank_transfer",
        "ongoing",
        "processing",
        "otp",
        "send_otp",
        "send_pin",
        "send_birthday",
        "send_phone",
        "send_address",
      ].includes(paystackData.status)
    ) {
      return res.status(202).json({
        success: true,
        processing: false,
        paymentStatus: "PENDING",
        message: "Payment is awaiting confirmation from Paystack",
      });
    }

    // --------------------------------------------------------
    // FAILED PAYMENT
    // --------------------------------------------------------

    if (["failed", "abandoned", "reversed"].includes(paystackData.status)) {
      await prisma.payment.updateMany({
        where: {
          id: localPayment.id,
          status: "PENDING",
        },

        data: {
          status: "FAILED",
        },
      });

      return res.status(400).json({
        success: false,
        paymentStatus: "FAILED",
        message: "Payment was not successful",
      });
    }

    // --------------------------------------------------------
    // PROCESS SUCCESSFUL PAYMENT
    // --------------------------------------------------------

    if (paystackData.status !== "success") {
      return res.status(202).json({
        success: true,
        paymentStatus: "PENDING",
        message: "Payment is awaiting confirmation from Paystack",
      });
    }

    const result = await processSuccessfulPayment(reference, paystackData);

    if (result.processing) {
      return res.status(202).json({
        success: true,
        processing: true,
        paymentStatus: "PROCESSING",
        message: "Payment is currently being processed",
      });
    }

    return res.status(200).json({
      success: true,

      message: result.alreadyProcessed
        ? "Payment already processed"
        : "Payment verified successfully",

      paymentStatus: "SUCCESS",
      order: result.order,
    });
  } catch (error) {
    console.error(
      "Verify payment error:",
      error.response?.data || error.message,
    );

    if (error.message?.startsWith("INSUFFICIENT_STOCK:")) {
      return res.status(409).json({
        success: false,
        requiresRefund: true,

        message:
          "Paystack confirmed payment, but one or more products are no longer available. This payment requires manual review or refund.",
      });
    }

    if (error.message === "PAYMENT_AMOUNT_MISMATCH") {
      return res.status(400).json({
        success: false,
        message: "Payment amount does not match the order total",
      });
    }

    if (error.message === "PAYMENT_CURRENCY_MISMATCH") {
      return res.status(400).json({
        success: false,
        message: "Payment currency does not match the expected currency",
      });
    }

    if (error.message === "PAYMENT_REFERENCE_MISMATCH") {
      return res.status(400).json({
        success: false,
        message: "Payment reference does not match",
      });
    }

    if (error.message === "PAYMENT_NOT_SUCCESSFUL") {
      return res.status(400).json({
        success: false,
        message: "Payment has not been completed successfully",
      });
    }

    if (
      error.message === "ORDER_CANCELLED" ||
      error.message === "ORDER_ALREADY_PAID"
    ) {
      return res.status(409).json({
        success: false,
        requiresRefund: true,

        message:
          "Paystack received payment for an order that cannot be processed. Manual review or refund is required.",
      });
    }

    return res.status(502).json({
      success: false,
      message:
        error.response?.data?.message ||
        "Unable to verify payment with Paystack",
    });
  }
};

// ============================================================
// OPTIONAL PAYSTACK WEBHOOK
// ============================================================
//
// The application does not depend on this webhook for payment
// confirmation. Customer verification/polling can confirm payments.
//
// Keep this endpoint as a backup if you configure a public webhook
// URL later.
//
// ============================================================

export const paystackWebhook = async (req, res) => {
  try {
    const signature = req.headers["x-paystack-signature"];

    if (!signature) {
      return res.sendStatus(401);
    }

    if (!req.rawBody) {
      console.error("Paystack webhook raw body is missing");
      return res.sendStatus(500);
    }

    if (!isPaystackConfigured()) {
      return res.sendStatus(500);
    }

    const hash = crypto
      .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
      .update(req.rawBody)
      .digest("hex");

    const hashBuffer = Buffer.from(hash);
    const signatureBuffer = Buffer.from(signature);

    if (
      hashBuffer.length !== signatureBuffer.length ||
      !crypto.timingSafeEqual(hashBuffer, signatureBuffer)
    ) {
      return res.sendStatus(401);
    }

    const event = req.body;
    const paystackData = event.data;
    const reference = paystackData?.reference;

    if (!reference) {
      return res.sendStatus(200);
    }

    const payment = await prisma.payment.findUnique({
      where: {
        reference,
      },
    });

    if (!payment) {
      console.warn("Webhook payment not found:", reference);
      return res.sendStatus(200);
    }

    if (event.event === "charge.success") {
      if (payment.status === "SUCCESS" || payment.status === "PROCESSING") {
        return res.sendStatus(200);
      }

      try {
        await processSuccessfulPayment(reference, paystackData);
        return res.sendStatus(200);
      } catch (processingError) {
        console.error(
          "Webhook payment processing error:",
          processingError.message,
        );

        return res.sendStatus(500);
      }
    }

    if (event.event === "bank.transfer.rejected") {
      if (payment.status === "PENDING") {
        await prisma.payment.updateMany({
          where: {
            id: payment.id,
            status: "PENDING",
          },

          data: {
            status: "FAILED",
          },
        });
      }

      return res.sendStatus(200);
    }

    return res.sendStatus(200);
  } catch (error) {
    console.error("Paystack webhook error:", error);

    return res.sendStatus(500);
  }
};

// ============================================================
// REFUND PAYMENT - ADMIN
// ============================================================

export const refundPayment = async (req, res) => {
  try {
    const { reference } = req.params;

    const { reason = "Refund requested by administrator" } = req.body || {};

    if (!reference) {
      return res.status(400).json({
        success: false,
        message: "Payment reference is required",
      });
    }

    if (!isPaystackConfigured()) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured",
      });
    }

    // --------------------------------------------------------
    // FIND PAYMENT
    // --------------------------------------------------------

    const payment = await prisma.payment.findUnique({
      where: {
        reference,
      },

      include: {
        order: true,
      },
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
    }

    if (payment.provider !== "PAYSTACK") {
      return res.status(400).json({
        success: false,
        message: "This payment was not processed by Paystack",
      });
    }

    if (payment.status === "REFUNDED") {
      return res.status(409).json({
        success: false,
        message: "This payment has already been refunded",
      });
    }

    if (payment.status !== "SUCCESS" && payment.status !== "FAILED") {
      return res.status(400).json({
        success: false,
        message: "This payment cannot be refunded in its current state",
      });
    }

    // --------------------------------------------------------
    // VERIFY TRANSACTION WITH PAYSTACK
    // --------------------------------------------------------

    const verificationResponse = await axios.get(
      `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,

      {
        headers: getPaystackHeaders(),
        timeout: 15000,
      },
    );

    const transaction = verificationResponse.data?.data;

    if (!transaction || transaction.status !== "success") {
      return res.status(400).json({
        success: false,
        message: "Paystack does not show this transaction as successfully paid",
      });
    }

    // --------------------------------------------------------
    // VERIFY AMOUNT
    // --------------------------------------------------------

    const expectedAmountInKobo = Math.round(Number(payment.amount) * 100);

    if (Number(transaction.amount) !== expectedAmountInKobo) {
      return res.status(409).json({
        success: false,
        message: "Paystack transaction amount does not match the local payment",
      });
    }

    // --------------------------------------------------------
    // REQUEST REFUND
    // --------------------------------------------------------

    const refundResponse = await axios.post(
      `${PAYSTACK_BASE_URL}/refund`,

      {
        transaction: reference,
      },

      {
        headers: getPaystackHeaders(),
        timeout: 15000,
      },
    );

    if (!refundResponse.data?.status || !refundResponse.data?.data) {
      return res.status(502).json({
        success: false,
        message: "Paystack could not process the refund request",
      });
    }

    const refund = refundResponse.data.data;
    const refundStatus = String(refund.status || "").toLowerCase();

    // --------------------------------------------------------
    // REFUND COMPLETED
    // --------------------------------------------------------

    if (refundStatus === "processed") {
      const refundReason =
        reason?.trim() || "Refund requested by administrator";

      const result = await prisma.$transaction(
        async (tx) => {
          const updatedPayment = await tx.payment.update({
            where: {
              id: payment.id,
            },

            data: {
              status: "REFUNDED",
              refundedAt: new Date(),
              refundReason,
            },
          });

          const refundedOrder = await tx.order.update({
            where: {
              orderId: payment.orderId,
            },

            data: {
              paymentStatus: "REFUNDED",
              orderStatus: "CANCELLED",
            },
          });

          await tx.orderStatusHistory.create({
            data: {
              orderId: payment.orderId,
              status: "CANCELLED",
              note: `Payment refunded. ${refundReason}`,
            },
          });

          return {
            updatedPayment,
            refundedOrder,
          };
        },
        {
          maxWait: 10000,
          timeout: 30000,
        },
      );

      // ------------------------------------------------------
      // SEND REFUND EMAIL
      // ------------------------------------------------------

      try {
        await sendRefundCompletedEmail(
          result.refundedOrder,
          result.updatedPayment,
        );

        console.log(
          `Refund confirmation email sent to ${result.refundedOrder.customerEmail}`,
        );
      } catch (emailError) {
        console.error(
          "Refund confirmation email failed:",
          emailError.response?.body || emailError.message,
        );
      }

      return res.status(200).json({
        success: true,
        message: "Payment refunded successfully",
        payment: result.updatedPayment,
      });
    }

    // --------------------------------------------------------
    // REFUND STILL PROCESSING
    // --------------------------------------------------------

    return res.status(202).json({
      success: true,
      refundPending: true,

      message:
        "Refund request has been accepted by Paystack and is being processed",

      refund: {
        status: refund.status,
        id: refund.id ?? null,
      },
    });
  } catch (error) {
    console.error(
      "Refund payment error:",
      error.response?.data || error.message,
    );

    return res.status(500).json({
      success: false,
      message: "Unable to process refund",
    });
  }
};
