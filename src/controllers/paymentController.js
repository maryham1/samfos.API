import axios from "axios";
import crypto from "crypto";

import { prisma } from "../config/db.js";

import {
  sendPaymentSuccessfulEmail,
  sendRefundCompletedEmail,
} from "../config/resend.js";

// ============================================================
// PAYSTACK CONFIG
// ============================================================

const PAYSTACK_BASE_URL = "https://api.paystack.co";

// ============================================================
// HELPER: GENERATE PAYMENT REFERENCE
// ============================================================

const generatePaymentReference = () => {
  const random = crypto.randomBytes(6).toString("hex").toUpperCase();

  return `SAM-PAY-${Date.now()}-${random}`;
};

// ============================================================
// HELPER: VERIFY PAYSTACK PAYMENT DATA
// ============================================================

const validatePaystackPayment = (payment, paystackData) => {
  if (paystackData.status !== "success") {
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
// HELPER: GET ALREADY PROCESSED ORDER
// ============================================================

const getProcessedOrder = async (orderId) => {
  return prisma.order.findUnique({
    where: {
      orderId,
    },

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
// HELPER: PROCESS SUCCESSFUL PAYMENT
// ============================================================
//
// Both:
//
// 1. Manual verification
// 2. Paystack webhook
//
// call this function.
//
// PROCESSING is used as a temporary lock.
//
// Only ONE request can change:
//
// PENDING → PROCESSING
//
// This prevents webhook + manual verification
// from deducting stock twice.
//
// ============================================================

const processSuccessfulPayment = async (reference, paystackData) => {
  // ----------------------------------------------------------
  // FIND PAYMENT
  // ----------------------------------------------------------

  const payment = await prisma.payment.findUnique({
    where: {
      reference,
    },

    include: {
      order: true,
    },
  });

  if (!payment) {
    throw new Error("PAYMENT_RECORD_NOT_FOUND");
  }

  // ----------------------------------------------------------
  // ALREADY SUCCESSFUL
  // ----------------------------------------------------------

  if (payment.status === "SUCCESS") {
    const order = await getProcessedOrder(payment.orderId);

    return {
      alreadyProcessed: true,
      processing: false,
      order,
    };
  }

  // ----------------------------------------------------------
  // ANOTHER REQUEST IS CURRENTLY PROCESSING IT
  // ----------------------------------------------------------

  if (payment.status === "PROCESSING") {
    return {
      alreadyProcessed: false,
      processing: true,
      order: payment.order,
    };
  }

  // ----------------------------------------------------------
  // PAYMENT MUST BE PENDING
  // ----------------------------------------------------------

  if (payment.status !== "PENDING") {
    throw new Error("PAYMENT_NOT_PROCESSABLE");
  }

  // ----------------------------------------------------------
  // VERIFY PAYSTACK DATA BEFORE CLAIMING PAYMENT
  // ----------------------------------------------------------

  validatePaystackPayment(payment, paystackData);

  // ----------------------------------------------------------
  // ATOMICALLY CLAIM PAYMENT
  // ----------------------------------------------------------

  const claim = await prisma.payment.updateMany({
    where: {
      id: payment.id,
      status: "PENDING",
    },

    data: {
      status: "PROCESSING",
    },
  });

  // ----------------------------------------------------------
  // ANOTHER REQUEST CLAIMED IT FIRST
  // ----------------------------------------------------------

  if (claim.count !== 1) {
    const latestPayment = await prisma.payment.findUnique({
      where: {
        id: payment.id,
      },

      include: {
        order: true,
      },
    });

    if (latestPayment?.status === "SUCCESS") {
      const order = await getProcessedOrder(latestPayment.orderId);

      return {
        alreadyProcessed: true,
        processing: false,
        order,
      };
    }

    return {
      alreadyProcessed: false,
      processing: true,
      order: latestPayment?.order || payment.order,
    };
  }

  // ----------------------------------------------------------
  // PROCESS ORDER + INVENTORY
  // ----------------------------------------------------------

  try {
    const result = await prisma.$transaction(async (tx) => {
      // --------------------------------------------------
      // GET CLAIMED PAYMENT
      // --------------------------------------------------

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

      // --------------------------------------------------
      // GET ORDER
      // --------------------------------------------------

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

      // --------------------------------------------------
      // DEDUCT STOCK
      // --------------------------------------------------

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

        // ------------------------------------------------
        // GET NEW STOCK
        // ------------------------------------------------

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

        // ------------------------------------------------
        // UPDATE AVAILABILITY
        // ------------------------------------------------

        await tx.product.update({
          where: {
            productId: item.productId,
          },

          data: {
            availability:
              updatedProduct.stockQuantity > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
          },
        });

        // ------------------------------------------------
        // RECORD INVENTORY SALE
        // ------------------------------------------------

        await tx.inventoryMovement.create({
          data: {
            productId: item.productId,

            type: "SALE",

            quantity: -item.quantity,

            reason: `Sold through order ${order.orderNumber}`,
          },
        });
      }

      // --------------------------------------------------
      // MARK PAYMENT SUCCESSFUL
      // --------------------------------------------------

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

      // --------------------------------------------------
      // MARK ORDER PAID
      // --------------------------------------------------

      const updatedOrder = await tx.order.update({
        where: {
          orderId: order.orderId,
        },

        data: {
          paymentStatus: "SUCCESS",

          orderStatus: "PAID",
        },
      });

      // --------------------------------------------------
      // ORDER STATUS HISTORY
      // --------------------------------------------------

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.orderId,

          status: "PAID",

          note: "Payment successfully verified",
        },
      });

      return {
        alreadyProcessed: false,

        processing: false,

        payment: updatedPayment,

        order: updatedOrder,
      };
    });

    // --------------------------------------------------------
    // GET COMPLETE ORDER FOR EMAIL
    // --------------------------------------------------------
    //
    // The transaction above only returns the basic order.
    //
    // Now that the transaction has committed successfully,
    // fetch the complete order before sending the email.
    // --------------------------------------------------------

    const completedOrder = await getProcessedOrder(result.order.orderId);

    // --------------------------------------------------------
    // SEND PAYMENT SUCCESSFUL EMAIL
    // --------------------------------------------------------
    //
    // IMPORTANT:
    //
    // Email is sent AFTER the database transaction.
    //
    // If resend fails, the successful payment,
    // stock deduction and order update remain successful.
    // --------------------------------------------------------

    try {
      await sendPaymentSuccessfulEmail(completedOrder);

      console.log(
        `Payment confirmation email sent to ${completedOrder.customerEmail}`,
      );
    } catch (emailError) {
      console.error(
        "Failed to send payment confirmation email:",
        emailError.response?.body || emailError.message,
      );
    }

    // Return the complete order
    result.order = completedOrder;

    return result;
  } catch (error) {
    /*
     * The transaction above rolls back:
     *
     * - stock deduction
     * - SALE movements
     * - order update
     *
     * But PROCESSING was set BEFORE the
     * transaction.
     */

    try {
      await prisma.payment.updateMany({
        where: {
          id: payment.id,

          status: "PROCESSING",
        },

        data: {
          status: "FAILED",
        },
      });
    } catch (paymentUpdateError) {
      console.error(
        "Unable to update failed payment state:",
        paymentUpdateError,
      );
    }

    throw error;
  }
};

// ============================================================
// INITIALIZE PAYMENT
// ============================================================

export const initializePayment = async (req, res) => {
  try {
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required",
      });
    }

    // --------------------------------------------------------
    // CHECK PAYSTACK CONFIG
    // --------------------------------------------------------

    if (!process.env.PAYSTACK_SECRET_KEY) {
      console.error("PAYSTACK_SECRET_KEY is not configured");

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

    // --------------------------------------------------------
    // CANCELLED ORDER
    // --------------------------------------------------------

    if (order.orderStatus === "CANCELLED") {
      return res.status(400).json({
        success: false,
        message: "Payment cannot be made for a cancelled order",
      });
    }

    // --------------------------------------------------------
    // ALREADY PAID
    // --------------------------------------------------------

    if (
      order.paymentStatus === "SUCCESS" ||
      order.payments.some((payment) => payment.status === "SUCCESS")
    ) {
      return res.status(409).json({
        success: false,
        message: "This order has already been paid",
      });
    }

    // --------------------------------------------------------
    // PAYMENT CURRENTLY PROCESSING
    // --------------------------------------------------------

    if (order.payments.some((payment) => payment.status === "PROCESSING")) {
      return res.status(409).json({
        success: false,
        message: "A payment for this order is currently being processed",
      });
    }

    // --------------------------------------------------------
    // GENERATE PAYMENT REFERENCE
    // --------------------------------------------------------

    const reference = generatePaymentReference();

    // --------------------------------------------------------
    // CALCULATE AMOUNT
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
    // CREATE LOCAL PENDING PAYMENT
    // --------------------------------------------------------

    const payment = await prisma.payment.create({
      data: {
        orderId: order.orderId,

        provider: "PAYSTACK",

        reference,

        amount: order.totalAmount,

        currency: "NGN",

        status: "PENDING",
      },
    });

    try {
      // ------------------------------------------------------
      // INITIALIZE PAYSTACK
      // ------------------------------------------------------

      const response = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,

        {
          email: order.customerEmail,

          amount: amountInKobo,

          reference,

          currency: "NGN",

          callback_url: process.env.PAYSTACK_CALLBACK_URL,

          metadata: {
            orderId: order.orderId,

            orderNumber: order.orderNumber,
          },
        },

        {
          headers: {
            Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,

            "Content-Type": "application/json",
          },

          timeout: 15000,
        },
      );

      if (!response.data?.status || !response.data?.data) {
        throw new Error("PAYSTACK_INITIALIZATION_FAILED");
      }

      return res.status(200).json({
        success: true,

        message: "Payment initialized successfully",

        payment: {
          reference: payment.reference,

          authorizationUrl: response.data.data.authorization_url,

          accessCode: response.data.data.access_code,
        },
      });
    } catch (paystackError) {
      console.error(
        "Paystack initialization error:",
        paystackError.response?.data || paystackError.message,
      );

      await prisma.payment.updateMany({
        where: {
          id: payment.id,

          status: "PENDING",
        },

        data: {
          status: "FAILED",
        },
      });

      return res.status(502).json({
        success: false,

        message: "Unable to initialize payment with Paystack",
      });
    }
  } catch (error) {
    console.error("Initialize payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to initialize payment",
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

        message: "Payment already verified",

        order: localPayment.order,
      });
    }

    // --------------------------------------------------------
    // CURRENTLY PROCESSING
    // --------------------------------------------------------

    if (localPayment.status === "PROCESSING") {
      return res.status(202).json({
        success: true,

        processing: true,

        message: "Payment is currently being processed",
      });
    }

    // --------------------------------------------------------
    // VERIFY WITH PAYSTACK
    // --------------------------------------------------------

    const response = await axios.get(
      `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(
        reference,
      )}`,

      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        },

        timeout: 15000,
      },
    );

    const paystackData = response.data?.data;

    if (!paystackData) {
      return res.status(400).json({
        success: false,
        message: "Unable to verify payment",
      });
    }

    if (paystackData.status !== "success") {
      return res.status(400).json({
        success: false,
        message: "Payment has not been completed successfully",
      });
    }

    // --------------------------------------------------------
    // PROCESS SUCCESSFUL PAYMENT
    // --------------------------------------------------------

    const result = await processSuccessfulPayment(reference, paystackData);

    if (result.processing) {
      return res.status(202).json({
        success: true,

        processing: true,

        message: "Payment is currently being processed",
      });
    }

    return res.status(200).json({
      success: true,

      message: result.alreadyProcessed
        ? "Payment already processed"
        : "Payment verified successfully",

      order: result.order,
    });
  } catch (error) {
    console.error(
      "Verify payment error:",
      error.response?.data || error.message,
    );

    // --------------------------------------------------------
    // STOCK CONFLICT
    // --------------------------------------------------------

    if (error.message?.startsWith("INSUFFICIENT_STOCK:")) {
      return res.status(409).json({
        success: false,

        requiresRefund: true,

        message:
          "Payment was successful, but one or more products are no longer available. This payment requires refund or manual review.",
      });
    }

    // --------------------------------------------------------
    // AMOUNT MISMATCH
    // --------------------------------------------------------

    if (error.message === "PAYMENT_AMOUNT_MISMATCH") {
      return res.status(400).json({
        success: false,

        message: "Payment amount does not match the order total",
      });
    }

    // --------------------------------------------------------
    // CURRENCY MISMATCH
    // --------------------------------------------------------

    if (error.message === "PAYMENT_CURRENCY_MISMATCH") {
      return res.status(400).json({
        success: false,

        message: "Payment currency does not match the expected currency",
      });
    }

    // --------------------------------------------------------
    // REFERENCE MISMATCH
    // --------------------------------------------------------

    if (error.message === "PAYMENT_REFERENCE_MISMATCH") {
      return res.status(400).json({
        success: false,

        message: "Payment reference does not match",
      });
    }

    // --------------------------------------------------------
    // PAYMENT NOT SUCCESSFUL
    // --------------------------------------------------------

    if (error.message === "PAYMENT_NOT_SUCCESSFUL") {
      return res.status(400).json({
        success: false,

        message: "Payment has not been completed successfully",
      });
    }

    // --------------------------------------------------------
    // ORDER CANCELLED
    // --------------------------------------------------------

    if (error.message === "ORDER_CANCELLED") {
      return res.status(409).json({
        success: false,

        requiresRefund: true,

        message:
          "Payment was received for a cancelled order. Manual review or refund is required.",
      });
    }

    return res.status(500).json({
      success: false,

      message: "Unable to verify payment",
    });
  }
};

// ============================================================
// PAYSTACK WEBHOOK
// ============================================================

export const paystackWebhook = async (req, res) => {
  try {
    // --------------------------------------------------------
    // VERIFY SIGNATURE
    // --------------------------------------------------------

    const signature = req.headers["x-paystack-signature"];

    if (!signature) {
      return res.sendStatus(401);
    }

    if (!req.rawBody) {
      console.error("Paystack webhook raw body is missing");

      return res.sendStatus(500);
    }

    if (!process.env.PAYSTACK_SECRET_KEY) {
      console.error("PAYSTACK_SECRET_KEY is missing");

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

    // --------------------------------------------------------
    // EVENT
    // --------------------------------------------------------

    const event = req.body;

    if (event.event !== "charge.success") {
      return res.sendStatus(200);
    }

    const paystackData = event.data;

    const reference = paystackData?.reference;

    if (!reference) {
      console.error("Paystack webhook has no payment reference");

      return res.sendStatus(200);
    }

    // --------------------------------------------------------
    // FIND LOCAL PAYMENT
    // --------------------------------------------------------

    const payment = await prisma.payment.findUnique({
      where: {
        reference,
      },
    });

    if (!payment) {
      console.error("Webhook payment not found:", reference);

      return res.sendStatus(200);
    }

    // --------------------------------------------------------
    // ALREADY PROCESSED
    // --------------------------------------------------------

    if (payment.status === "SUCCESS") {
      return res.sendStatus(200);
    }

    // --------------------------------------------------------
    // ANOTHER REQUEST IS PROCESSING IT
    // --------------------------------------------------------

    if (payment.status === "PROCESSING") {
      return res.sendStatus(200);
    }

    // --------------------------------------------------------
    // PROCESS PAYMENT
    // --------------------------------------------------------

    try {
      await processSuccessfulPayment(reference, paystackData);
    } catch (processingError) {
      console.error(
        "Webhook payment processing error:",
        processingError.message,
      );

      if (processingError.message?.startsWith("INSUFFICIENT_STOCK:")) {
        console.error(
          `Paid order requires refund because of insufficient stock. Reference: ${reference}`,
        );

        return res.sendStatus(200);
      }

      if (
        processingError.message === "ORDER_CANCELLED" ||
        processingError.message === "ORDER_ALREADY_PAID"
      ) {
        console.error(
          `Payment requires manual review/refund. Reference: ${reference}`,
        );

        return res.sendStatus(200);
      }

      return res.sendStatus(500);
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

    const { reason = "Refund requested by administrator" } = req.body;

    // --------------------------------------------------------
    // VALIDATION
    // --------------------------------------------------------

    if (!reference) {
      return res.status(400).json({
        success: false,

        message: "Payment reference is required",
      });
    }

    if (!process.env.PAYSTACK_SECRET_KEY) {
      console.error("PAYSTACK_SECRET_KEY is not configured");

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

    // --------------------------------------------------------
    // ALREADY REFUNDED
    // --------------------------------------------------------

    if (payment.status === "REFUNDED") {
      return res.status(409).json({
        success: false,

        message: "This payment has already been refunded",
      });
    }

    // --------------------------------------------------------
    // ONLY PAID PAYMENTS CAN BE REFUNDED
    // --------------------------------------------------------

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
      `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(
        reference,
      )}`,

      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        },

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
    // REQUEST REFUND FROM PAYSTACK
    // --------------------------------------------------------

    const refundResponse = await axios.post(
      `${PAYSTACK_BASE_URL}/refund`,

      {
        transaction: reference,
      },

      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,

          "Content-Type": "application/json",
        },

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
      const updatedPayment = await prisma.payment.update({
        where: {
          id: payment.id,
        },

        data: {
          status: "REFUNDED",

          refundedAt: new Date(),

          refundReason: reason?.trim() || "Refund requested by administrator",
        },
      });

      // ------------------------------------------------------
      // UPDATE ORDER
      // ------------------------------------------------------

      const refundedOrder = await prisma.order.update({
        where: {
          orderId: payment.orderId,
        },

        data: {
          paymentStatus: "REFUNDED",

          orderStatus: "CANCELLED",
        },
      });

      // ------------------------------------------------------
      // ORDER STATUS HISTORY
      // ------------------------------------------------------

      await prisma.orderStatusHistory.create({
        data: {
          orderId: payment.orderId,

          status: "CANCELLED",

          note: `Payment refunded. ${
            reason?.trim() || "Refund requested by administrator"
          }`,
        },
      });

      // ------------------------------------------------------
      // SEND REFUND COMPLETED EMAIL
      // ------------------------------------------------------
      //
      // Only send this email after Paystack reports
      // that the refund is processed.
      // ------------------------------------------------------

      try {
        await sendRefundCompletedEmail(refundedOrder, updatedPayment);

        console.log(
          `Refund confirmation email sent to ${refundedOrder.customerEmail}`,
        );
      } catch (emailError) {
        console.error(
          "Failed to send refund confirmation email:",
          emailError.response?.body || emailError.message,
        );
      }

      return res.status(200).json({
        success: true,

        message: "Payment refunded successfully",

        payment: updatedPayment,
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
