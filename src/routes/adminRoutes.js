import express from "express";

import {
  registerAdmin,
  loginAdmin,
  logoutAdmin,
  getCurrentAdmin,
  forgotPassword,
  resetPassword,
  changePassword,
} from "../controllers/authController.js";

import {
  getAllAdmins,
  updateAdmin,
  deleteAdmin,
} from "../controllers/adminController.js";

import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";
import { validate } from "../middleware/validate.js";

import {
  loginAdminSchema,
  registerAdminSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} from "../validators/adminValidator.js";

const router = express.Router();

// ============================================================
// AUTHENTICATION ROUTES
// ============================================================

// Login
router.post("/login", validate(loginAdminSchema), loginAdmin);

// Forgot password
router.post("/forgot-password", validate(forgotPasswordSchema), forgotPassword);

// Reset password
router.post("/reset-password", validate(resetPasswordSchema), resetPassword);

// Current logged-in admin
router.get("/me", protectAdmin, getCurrentAdmin);

// Logout
router.post("/logout", protectAdmin, logoutAdmin);

// Change password
router.patch(
  "/change-password",
  protectAdmin,
  validate(changePasswordSchema),
  changePassword,
);

// Register an admin or staff account
router.post(
  "/register",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN", "ADMIN"),
  validate(registerAdminSchema),
  registerAdmin,
);

// ============================================================
// ADMIN MANAGEMENT ROUTES
// ============================================================

// Get all admin accounts
router.get(
  "/",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN", "ADMIN"),
  getAllAdmins,
);

// Edit an admin or staff account
router.patch(
  "/:id",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN", "ADMIN"),
  updateAdmin,
);

// Delete an admin or staff account
router.delete(
  "/:id",
  protectAdmin,
  authorizeRoles("SUPER_ADMIN", "ADMIN"),
  deleteAdmin,
);

export default router;
