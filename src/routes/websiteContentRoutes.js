import express from "express";

import {
  getHeroImages,
  getAboutImages,
  getAdminSiteImages,
  createSiteImage,
  updateSiteImage,
  deleteSiteImage,
  reorderSiteImages,
  getPublicProjects,
  getAdminProjects,
  createProject,
  updateProject,
  deleteProject,
  updateProjectPublishStatus,
} from "../controllers/websiteContentController.js";

import { protectAdmin } from "../middleware/adminAuth.js";
import { authorizeRoles } from "../middleware/adminAuthorization.js";
import upload from "../middleware/upload.js";

const router = express.Router();

const protectContentAdmin = [
  protectAdmin,
  authorizeRoles("SUPER_ADMIN", "ADMIN", "STAFF"),
];

// ============================================================
// PUBLIC ROUTES
// ============================================================

router.get("/hero", getHeroImages);
router.get("/about", getAboutImages);
router.get("/projects", getPublicProjects);

// ============================================================
// ADMIN IMAGE ROUTES
// ============================================================

router.get("/admin/images", ...protectContentAdmin, getAdminSiteImages);

router.post(
  "/admin/images",
  ...protectContentAdmin,
  upload.single("image"),
  createSiteImage,
);

// Keep this route before /admin/images/:id.
router.patch(
  "/admin/images/reorder",
  ...protectContentAdmin,
  reorderSiteImages,
);

router.patch(
  "/admin/images/:id",
  ...protectContentAdmin,
  upload.single("image"),
  updateSiteImage,
);

router.delete("/admin/images/:id", ...protectContentAdmin, deleteSiteImage);

// ============================================================
// ADMIN PROJECT ROUTES
// ============================================================

router.get("/admin/projects", ...protectContentAdmin, getAdminProjects);

router.post(
  "/admin/projects",
  ...protectContentAdmin,
  upload.single("image"),
  createProject,
);

router.patch(
  "/admin/projects/:projectId",
  ...protectContentAdmin,
  upload.single("image"),
  updateProject,
);

router.patch(
  "/admin/projects/:projectId/publish",
  ...protectContentAdmin,
  updateProjectPublishStatus,
);

router.delete(
  "/admin/projects/:projectId",
  ...protectContentAdmin,
  deleteProject,
);

export default router;
