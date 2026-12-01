import crypto from "crypto";

import { prisma } from "../config/db.js";

import { sendOrderStatusEmail } from "../config/resend.js";

// ============================================================
// CONSTANTS
// ============================================================

const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID",
  "PROCESSING",
  "READY_FOR_DELIVERY",
  "SHIPPED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
];

const PAYMENT_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SUCCESS",
  "FAILED",
  "REFUNDED",
];

// ============================================================
// HELPER FUNCTIONS
// ============================================================

const generateOrderNumber = () => {
  const randomPart = crypto.randomBytes(3).toString("hex").toUpperCase();

  return `SAM-${Date.now()}-${randomPart}`;
};

const generateTrackingToken = () => {
  return crypto.randomBytes(32).toString("hex");
};

// ============================================================
// CREATE ORDER
// ============================================================

export const createOrder = async (req, res) => {
  try {
    const {
      customerName,
      customerEmail,
      customerPhone,
      deliveryAddress,
      city,
      state,
      deliveryNote,
      items,
    } = req.body;

    // --------------------------------------------------------
    // Validate customer information
    // --------------------------------------------------------

    if (
      !customerName?.trim() ||
      !customerEmail?.trim() ||
      !customerPhone?.trim() ||
      !deliveryAddress?.trim() ||
      !city?.trim() ||
      !state?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Please provide all required customer and delivery information",
      });
    }

    // --------------------------------------------------------
    // Validate cart
    // --------------------------------------------------------

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty",
      });
    }

    // --------------------------------------------------------
    // Validate each cart item
    // --------------------------------------------------------

    for (const item of items) {
      if (!item.productId) {
        return res.status(400).json({
          success: false,
          message: "Every order item must contain a product ID",
        });
      }

      const quantity = Number(item.quantity);

      if (!Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({
          success: false,
          message: "Product quantity must be at least 1",
        });
      }
    }

    // --------------------------------------------------------
    // Prevent duplicate products
    // --------------------------------------------------------

    const productIds = items.map((item) => item.productId);

    const uniqueProductIds = [...new Set(productIds)];

    if (uniqueProductIds.length !== productIds.length) {
      return res.status(400).json({
        success: false,
        message: "The same product cannot appear more than once in an order",
      });
    }

    // --------------------------------------------------------
    // Fetch products from database
    // --------------------------------------------------------

    const products = await prisma.product.findMany({
      where: {
        productId: {
          in: uniqueProductIds,
        },

        published: true,
      },
    });

    if (products.length !== uniqueProductIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more products are unavailable",
      });
    }

    // --------------------------------------------------------
    // Build order items
    // --------------------------------------------------------

    let subtotal = 0;

    const orderItems = [];

    for (const item of items) {
      const product = products.find(
        (product) => product.productId === item.productId,
      );

      const quantity = Number(item.quantity);

      if (product.availability !== "IN_STOCK") {
        return res.status(409).json({
          success: false,
          message: `${product.name} is currently out of stock`,
        });
      }

      /*
       * This is only a preliminary stock check.
       *
       * Stock should be checked again atomically
       * during successful payment processing.
       */

      if (product.stockQuantity < quantity) {
        return res.status(409).json({
          success: false,
          message: `Only ${product.stockQuantity} unit(s) of ${product.name} are currently available`,
        });
      }

      /*
       * Product price comes from database.
       * Never trust price from frontend.
       */

      const unitPrice = Number(product.price);

      const itemSubtotal = unitPrice * quantity;

      subtotal += itemSubtotal;

      orderItems.push({
        productId: product.productId,

        quantity,

        unitPrice,

        subtotal: itemSubtotal,
      });
    }

    // --------------------------------------------------------
    // Delivery fee
    // --------------------------------------------------------

    /*
     * Delivery is currently free.
     *
     * Later this can be calculated based
     * on state/location.
     */

    const deliveryFee = 0;

    const totalAmount = subtotal + deliveryFee;

    // --------------------------------------------------------
    // Generate identifiers
    // --------------------------------------------------------

    const orderNumber = generateOrderNumber();

    const trackingToken = generateTrackingToken();

    // --------------------------------------------------------
    // Create order
    // --------------------------------------------------------

    const order = await prisma.order.create({
      data: {
        orderNumber,

        customerName: customerName.trim(),

        customerEmail: customerEmail.trim().toLowerCase(),

        customerPhone: customerPhone.trim(),

        deliveryAddress: deliveryAddress.trim(),

        city: city.trim(),

        state: state.trim(),

        deliveryNote: deliveryNote?.trim() || null,

        subtotal,

        deliveryFee,

        totalAmount,

        paymentStatus: "PENDING",

        orderStatus: "PENDING_PAYMENT",

        trackingToken,

        items: {
          create: orderItems,
        },

        statusHistory: {
          create: {
            status: "PENDING_PAYMENT",

            note: "Order created and awaiting payment",
          },
        },
      },

      include: {
        items: {
          include: {
            product: {
              select: {
                productId: true,
                name: true,
                productImage: true,
                category: true,
              },
            },
          },
        },

        statusHistory: true,
      },
    });

    // --------------------------------------------------------
    // Response
    // --------------------------------------------------------

    return res.status(201).json({
      success: true,

      message: "Order created successfully",

      order: {
        orderId: order.orderId,

        orderNumber: order.orderNumber,

        customerName: order.customerName,

        customerEmail: order.customerEmail,

        subtotal: order.subtotal,

        deliveryFee: order.deliveryFee,

        totalAmount: order.totalAmount,

        paymentStatus: order.paymentStatus,

        orderStatus: order.orderStatus,

        items: order.items,

        createdAt: order.createdAt,
      },

      trackingToken: order.trackingToken,
    });
  } catch (error) {
    console.error("Create order error:", error);

    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "Unable to generate a unique order. Please try again.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create order",
    });
  }
};

// ============================================================
// GET ALL ORDERS - ADMIN
// ============================================================

export const getAdminOrders = async (req, res) => {
  try {
    const { status, paymentStatus } = req.query;

    // Validate order status
    if (status && !ORDER_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status",
      });
    }

    // Validate payment status
    if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment status",
      });
    }

    const where = {};

    if (status) {
      where.orderStatus = status;
    }

    if (paymentStatus) {
      where.paymentStatus = paymentStatus;
    }

    const orders = await prisma.order.findMany({
      where,

      include: {
        items: {
          include: {
            product: {
              select: {
                productId: true,
                name: true,
                productImage: true,
                category: true,
              },
            },
          },
        },

        payments: {
          orderBy: {
            createdAt: "desc",
          },
        },
      },

      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.error("Get admin orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch orders",
    });
  }
};

// ============================================================
// GET SINGLE ORDER - ADMIN
// ============================================================

export const getAdminOrderById = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await prisma.order.findUnique({
      where: {
        orderId,
      },

      include: {
        items: {
          include: {
            product: {
              select: {
                productId: true,
                name: true,
                productImage: true,
                category: true,
              },
            },
          },
        },

        payments: {
          orderBy: {
            createdAt: "desc",
          },
        },

        statusHistory: {
          orderBy: {
            createdAt: "asc",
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

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get admin order error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch order",
    });
  }
};

// ============================================================
// UPDATE ORDER STATUS - ADMIN
// ============================================================

export const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;

    const { status, note, location } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: "Order status is required",
      });
    }

    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status",
      });
    }

    const existingOrder = await prisma.order.findUnique({
      where: {
        orderId,
      },
    });

    if (!existingOrder) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (existingOrder.orderStatus === status) {
      return res.status(400).json({
        success: false,
        message: `Order is already ${status}`,
      });
    }

    /*
     * PAID should come from successful
     * payment verification.
     */

    if (status === "PAID" && existingOrder.paymentStatus !== "SUCCESS") {
      return res.status(400).json({
        success: false,
        message:
          "Order cannot be marked as PAID until payment has been verified",
      });
    }

    if (existingOrder.orderStatus === "DELIVERED") {
      return res.status(400).json({
        success: false,
        message: "A delivered order cannot be changed",
      });
    }

    if (existingOrder.orderStatus === "CANCELLED") {
      return res.status(400).json({
        success: false,
        message: "A cancelled order cannot be changed",
      });
    }

    // ------------------------------------------------------
    // Update order + status history atomically
    // ------------------------------------------------------

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.update({
        where: {
          orderId,
        },

        data: {
          orderStatus: status,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId,

          status,

          note: note?.trim() || `Order status changed to ${status}`,

          location: location?.trim() || null,
        },
      });

      return updated;
    });

    // ------------------------------------------------------
    // Send order status email
    // ------------------------------------------------------

    try {
      await sendOrderStatusEmail(updatedOrder, status);

      console.log(`Order status email sent to ${updatedOrder.customerEmail}`);
    } catch (emailError) {
      console.error(
        "Failed to send order status email:",
        emailError.response?.body || emailError.message,
      );
    }

    return res.status(200).json({
      success: true,

      message: "Order status updated successfully",

      order: updatedOrder,
    });
  } catch (error) {
    console.error("Update order status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update order status",
    });
  }
};

// ============================================================
// CANCEL ORDER
// ============================================================

export const cancelOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const { reason } = req.body;

    const order = await prisma.order.findUnique({
      where: {
        orderId,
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
        message: "Order has already been cancelled",
      });
    }

    if (order.orderStatus === "DELIVERED") {
      return res.status(400).json({
        success: false,
        message: "A delivered order cannot be cancelled",
      });
    }

    /*
     * Paid orders must go through
     * the refund process.
     */

    if (order.paymentStatus === "SUCCESS") {
      return res.status(400).json({
        success: false,
        message: "A paid order cannot be cancelled using this endpoint",
      });
    }

    const cancelledOrder = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.update({
        where: {
          orderId,
        },

        data: {
          orderStatus: "CANCELLED",
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId,

          status: "CANCELLED",

          note: reason?.trim() || "Order cancelled",
        },
      });

      return updated;
    });

    // --------------------------------------------------------
    // Send cancellation email
    // --------------------------------------------------------

    try {
      await sendOrderStatusEmail(cancelledOrder, "CANCELLED");

      console.log(`Cancellation email sent to ${cancelledOrder.customerEmail}`);
    } catch (emailError) {
      console.error(
        "Failed to send cancellation email:",
        emailError.response?.body || emailError.message,
      );
    }

    return res.status(200).json({
      success: true,

      message: "Order cancelled successfully",

      order: cancelledOrder,
    });
  } catch (error) {
    console.error("Cancel order error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to cancel order",
    });
  }
};

// ============================================================
// DELETE DELIVERED ORDER - ADMIN
// ============================================================

export const deleteDeliveredOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { orderId },
        select: {
          orderId: true,
          orderNumber: true,
          orderStatus: true,
        },
      });

      if (!order) {
        return {
          status: 404,
          body: {
            success: false,
            message: "Order not found",
          },
        };
      }

      if (!["DELIVERED", "CANCELLED"].includes(order.orderStatus)) {
        return {
          status: 400,
          body: {
            success: false,
            message: "Only delivered or cancelled orders can be deleted",
          },
        };
      }

      await tx.order.delete({
        where: { orderId },
      });

      return {
        status: 200,
        body: {
          success: true,
          message: `Order ${order.orderNumber} deleted successfully`,
        },
      };
    });

    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error("Delete delivered order error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete delivered order",
    });
  }
};
// ============================================================
// TRACK ORDER - PUBLIC
// ============================================================

export const trackOrder = async (req, res) => {
  try {
    const { orderNumber, trackingToken } = req.body;

    if (!orderNumber?.trim() || !trackingToken?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Order number and tracking token are required",
      });
    }

    const order = await prisma.order.findFirst({
      where: {
        orderNumber: orderNumber.trim(),

        trackingToken: trackingToken.trim(),
      },

      select: {
        orderNumber: true,

        customerName: true,

        orderStatus: true,

        paymentStatus: true,

        totalAmount: true,

        createdAt: true,

        statusHistory: {
          orderBy: {
            createdAt: "asc",
          },

          select: {
            status: true,
            note: true,
            location: true,
            createdAt: true,
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found or tracking information is invalid",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Track order error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to track order",
    });
  }
};

// ============================================================
// GET ORDER USING TRACKING TOKEN
// ============================================================

export const getOrderByTrackingToken = async (req, res) => {
  try {
    const { trackingToken } = req.params;

    if (!trackingToken) {
      return res.status(400).json({
        success: false,
        message: "Tracking token is required",
      });
    }

    const order = await prisma.order.findUnique({
      where: {
        trackingToken,
      },

      select: {
        orderNumber: true,

        customerName: true,

        deliveryAddress: true,

        city: true,

        state: true,

        subtotal: true,

        deliveryFee: true,

        totalAmount: true,

        paymentStatus: true,

        orderStatus: true,

        createdAt: true,

        items: {
          select: {
            quantity: true,
            unitPrice: true,
            subtotal: true,

            product: {
              select: {
                productId: true,
                name: true,
                productImage: true,
              },
            },
          },
        },

        statusHistory: {
          orderBy: {
            createdAt: "asc",
          },

          select: {
            status: true,
            note: true,
            location: true,
            createdAt: true,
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

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get tracked order error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch order",
    });
  }
};
