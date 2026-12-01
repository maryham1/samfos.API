import express from "express";

import {
  createOrder,
  getAdminOrders,
  getAdminOrderById,
  updateOrderStatus,
  cancelOrder,
  deleteDeliveredOrder,
  trackOrder,
  getOrderByTrackingToken,
} from "../controllers/orderController.js";

import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";
import { validate } from "../middleware/validate.js";

import {
  createOrderSchema,
  trackOrderSchema,
  updateOrderStatusSchema,
} from "../validators/orderValidator.js";

const router = express.Router();

// ============================================================
// ADMIN ROUTES
// SUPER_ADMIN, ADMIN AND STAFF
// ============================================================

// Get all orders
router.get(
  "/admin",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  getAdminOrders,
);

// Get one order
router.get(
  "/admin/:orderId",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  getAdminOrderById,
);

// Update order status
router.patch(
  "/admin/:orderId/status",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(updateOrderStatusSchema),
  updateOrderStatus,
);

// Cancel an order
router.patch(
  "/admin/:orderId/cancel",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  cancelOrder,
);

// Delete a delivered order only
router.delete(
  "/admin/:orderId",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  deleteDeliveredOrder,
);

// ============================================================
// PUBLIC / CUSTOMER ROUTES
// ============================================================

// Create a new guest order
router.post("/", validate(createOrderSchema), createOrder);

// Track order using order number + tracking token
router.post("/track", validate(trackOrderSchema), trackOrder);

// Get order directly using secure tracking token
router.get("/track/:trackingToken", getOrderByTrackingToken);

export default router;
