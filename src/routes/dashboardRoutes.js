import express from "express";

import { getDashboardStats } from "../controllers/dashboardController.js";
import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";

const router = express.Router();

// ============================================================
// ADMIN DASHBOARD
// ============================================================

router.get(
  "/",
  protectAdmin,
  authorizeRoles("ADMIN", "SUPER_ADMIN", "STAFF"),
  getDashboardStats,
);

export default router;
