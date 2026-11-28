import express from "express";

import {
  createAdvertisement,
  getAdminAdvertisements,
  getAdvertisementById,
  updateAdvertisement,
  updateAdvertisementStatus,
  deleteAdvertisement,
  getAdvertisements,
} from "../controllers/advertisementController.js";

import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";
import upload from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";

import {
  createAdvertisementSchema,
  updateAdvertisementSchema,
  updateAdvertisementStatusSchema,
  advertisementIdSchema,
} from "../validators/advertisementValidator.js";

const router = express.Router();

// ============================================================
// ADMIN ROUTES
// SUPER_ADMIN, ADMIN AND STAFF
// ============================================================

// Create advertisement
router.post(
  "/admin",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  upload.single("image"),
  validate(createAdvertisementSchema),
  createAdvertisement,
);

// Get all advertisements
router.get(
  "/admin",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  getAdminAdvertisements,
);

// Get single advertisement
router.get(
  "/admin/:id",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(advertisementIdSchema),
  getAdvertisementById,
);

// Update advertisement
router.patch(
  "/admin/:id",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  upload.single("image"),
  validate(updateAdvertisementSchema),
  updateAdvertisement,
);

// Activate / deactivate advertisement
router.patch(
  "/admin/:id/status",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  validate(updateAdvertisementStatusSchema),
  updateAdvertisementStatus,
);

// Delete advertisement
// Only SUPER_ADMIN can permanently delete
router.delete(
  "/admin/:id",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN"),
  validate(advertisementIdSchema),
  deleteAdvertisement,
);

// ============================================================
// PUBLIC ROUTES
// ============================================================

// Get active advertisements
router.get("/", getAdvertisements);

export default router;
