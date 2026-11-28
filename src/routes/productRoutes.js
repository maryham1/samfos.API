import express from "express";

import {
  createProduct,
  getAdminProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  updateProductPublishStatus,
  updateProductStock,
  getProductInventoryHistory,
  getProducts,
  getPublicProductById,
} from "../controllers/productController.js";

import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";
import upload from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";

import {
  createProductSchema,
  updateProductSchema,
  updateProductStockSchema,
  updateProductPublishStatusSchema,
  productIdSchema,
} from "../validators/productValidator.js";

const router = express.Router();

// ============================================================
// ADMIN ROUTES
// SUPER_ADMIN, ADMIN AND STAFF
// ============================================================

// Create product
router.post(
  "/",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  upload.single("productImage"),
  validate(createProductSchema),
  createProduct,
);

// Get all products for admin
router.get(
  "/admin",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  getAdminProducts,
);

// Get one product for admin
router.get(
  "/admin/:productId",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(productIdSchema),
  getProductById,
);

// Update product information
router.patch(
  "/admin/:productId",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  upload.single("productImage"),
  validate(updateProductSchema),
  updateProduct,
);

// Update product stock
router.patch(
  "/admin/:productId/stock",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(updateProductStockSchema),
  updateProductStock,
);

// Get product inventory history
router.get(
  "/admin/:productId/inventory",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(productIdSchema),
  getProductInventoryHistory,
);

// Publish / unpublish product
router.patch(
  "/admin/:productId/publish",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(updateProductPublishStatusSchema),
  updateProductPublishStatus,
);

// Delete product
// Only SUPER_ADMIN can permanently delete
router.delete(
  "/admin/:productId",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN"),
  validate(productIdSchema),
  deleteProduct,
);

// ============================================================
// PUBLIC ROUTES
// ============================================================

// Get all published products
router.get("/", getProducts);

// Get one published product
router.get("/:productId", validate(productIdSchema), getPublicProductById);

export default router;
