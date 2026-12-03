import cloudinary from "../config/cloudinary.js";
import { prisma } from "../config/db.js";
import { unlink } from "node:fs/promises";

// ============================================================
// HELPERS
// ============================================================

const removeLocalFile = async (filePath) => {
  if (!filePath) return;

  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Unable to remove temporary upload:", error);
    }
  }
};

const removeCloudinaryImage = async (publicId) => {
  if (!publicId) return;

  try {
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error("Unable to remove Cloudinary image:", error);
  }
};

const validSection = (section) => ["HERO", "ABOUT"].includes(section);

const validText = (value) =>
  typeof value === "string" && value.trim().length > 0;

// Exact Lucide icon names allowed for website projects.
const validProjectIcons = [
  "Sun",
  "Zap",
  "Snowflake",
  "Settings",
  "Building2",
  "BatteryCharging",
];

const validProjectIcon = (icon) =>
  typeof icon === "string" && validProjectIcons.includes(icon);

// ============================================================
// PUBLIC: GET HERO IMAGES
// GET /website-content/hero
// ============================================================

export const getHeroImages = async (req, res) => {
  try {
    const images = await prisma.siteImage.findMany({
      where: {
        section: "HERO",
        isActive: true,
      },
      orderBy: {
        displayOrder: "asc",
      },
      select: {
        id: true,
        imageUrl: true,
        alt: true,
        displayOrder: true,
      },
    });

    return res.status(200).json({
      success: true,
      count: images.length,
      images,
    });
  } catch (error) {
    console.error("Get hero images error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch hero images",
    });
  }
};

// ============================================================
// PUBLIC: GET ABOUT IMAGES
// GET /website-content/about
// ============================================================

export const getAboutImages = async (req, res) => {
  try {
    const images = await prisma.siteImage.findMany({
      where: {
        section: "ABOUT",
        isActive: true,
      },
      orderBy: {
        displayOrder: "asc",
      },
      select: {
        id: true,
        imageUrl: true,
        alt: true,
        displayOrder: true,
      },
    });

    return res.status(200).json({
      success: true,
      count: images.length,
      images,
    });
  } catch (error) {
    console.error("Get about images error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch About images",
    });
  }
};

// ============================================================
// ADMIN: GET ALL SITE IMAGES
// GET /website-content/admin/images
// Optional query: ?section=HERO or ?section=ABOUT
// ============================================================

export const getAdminSiteImages = async (req, res) => {
  try {
    const { section } = req.query;

    if (section && !validSection(section)) {
      return res.status(400).json({
        success: false,
        message: "Invalid image section",
      });
    }

    const images = await prisma.siteImage.findMany({
      where: section ? { section } : {},
      orderBy: [
        { section: "asc" },
        { displayOrder: "asc" },
        { createdAt: "desc" },
      ],
    });

    return res.status(200).json({
      success: true,
      count: images.length,
      images,
    });
  } catch (error) {
    console.error("Get admin site images error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch website images",
    });
  }
};

// ============================================================
// ADMIN: UPLOAD SITE IMAGE
// POST /website-content/admin/images
// Form fields: section, alt, displayOrder, image
// ============================================================

export const createSiteImage = async (req, res) => {
  let uploadedPublicId = null;

  try {
    const { section, alt, displayOrder } = req.body;

    if (!validSection(section)) {
      return res.status(400).json({
        success: false,
        message: "Section must be HERO or ABOUT",
      });
    }

    if (!req.file?.path) {
      return res.status(400).json({
        success: false,
        message: "Please select an image",
      });
    }

    const order = Number(displayOrder ?? 0);

    if (!Number.isInteger(order) || order < 0) {
      return res.status(400).json({
        success: false,
        message: "Display order must be a non-negative whole number",
      });
    }

    const imageResult = await cloudinary.uploader.upload(req.file.path, {
      folder: `samfos/website/${section.toLowerCase()}`,
    });

    uploadedPublicId = imageResult.public_id;

    const image = await prisma.siteImage.create({
      data: {
        section,
        imageUrl: imageResult.secure_url,
        imagePublicId: imageResult.public_id,
        alt: validText(alt) ? alt.trim() : null,
        displayOrder: order,
      },
    });

    uploadedPublicId = null;

    return res.status(201).json({
      success: true,
      message: "Website image uploaded successfully",
      image,
    });
  } catch (error) {
    console.error("Create site image error:", error);

    if (uploadedPublicId) {
      await removeCloudinaryImage(uploadedPublicId);
    }

    return res.status(500).json({
      success: false,
      message: "Unable to upload website image",
    });
  } finally {
    await removeLocalFile(req.file?.path);
  }
};

// ============================================================
// ADMIN: UPDATE SITE IMAGE
// PATCH /website-content/admin/images/:id
// ============================================================

export const updateSiteImage = async (req, res) => {
  let newPublicId = null;

  try {
    const { id } = req.params;
    const { alt, displayOrder, isActive } = req.body;

    const existingImage = await prisma.siteImage.findUnique({
      where: { id },
    });

    if (!existingImage) {
      return res.status(404).json({
        success: false,
        message: "Website image not found",
      });
    }

    const updateData = {};

    if (alt !== undefined) {
      if (typeof alt !== "string") {
        return res.status(400).json({
          success: false,
          message: "Alt text must be a string",
        });
      }

      updateData.alt = alt.trim() || null;
    }

    if (displayOrder !== undefined) {
      const order = Number(displayOrder);

      if (!Number.isInteger(order) || order < 0) {
        return res.status(400).json({
          success: false,
          message: "Display order must be a non-negative whole number",
        });
      }

      updateData.displayOrder = order;
    }

    if (isActive !== undefined) {
      if (isActive === true || isActive === "true") {
        updateData.isActive = true;
      } else if (isActive === false || isActive === "false") {
        updateData.isActive = false;
      } else {
        return res.status(400).json({
          success: false,
          message: "isActive must be true or false",
        });
      }
    }

    if (req.file) {
      const imageResult = await cloudinary.uploader.upload(req.file.path, {
        folder: `samfos/website/${existingImage.section.toLowerCase()}`,
      });

      newPublicId = imageResult.public_id;

      updateData.imageUrl = imageResult.secure_url;
      updateData.imagePublicId = imageResult.public_id;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide image details or a replacement image",
      });
    }

    const updatedImage = await prisma.siteImage.update({
      where: { id },
      data: updateData,
    });

    // Delete the old image only after the database update succeeds.
    if (newPublicId && existingImage.imagePublicId) {
      await removeCloudinaryImage(existingImage.imagePublicId);
    }

    newPublicId = null;

    return res.status(200).json({
      success: true,
      message: "Website image updated successfully",
      image: updatedImage,
    });
  } catch (error) {
    console.error("Update site image error:", error);

    if (newPublicId) {
      await removeCloudinaryImage(newPublicId);
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update website image",
    });
  } finally {
    await removeLocalFile(req.file?.path);
  }
};

// ============================================================
// ADMIN: DELETE SITE IMAGE
// DELETE /website-content/admin/images/:id
// ============================================================

export const deleteSiteImage = async (req, res) => {
  try {
    const { id } = req.params;

    const image = await prisma.siteImage.findUnique({
      where: { id },
    });

    if (!image) {
      return res.status(404).json({
        success: false,
        message: "Website image not found",
      });
    }

    await prisma.siteImage.delete({
      where: { id },
    });

    await removeCloudinaryImage(image.imagePublicId);

    return res.status(200).json({
      success: true,
      message: "Website image deleted successfully",
    });
  } catch (error) {
    console.error("Delete site image error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete website image",
    });
  }
};

// ============================================================
// ADMIN: REORDER SITE IMAGES
// PATCH /website-content/admin/images/reorder
// Body: { items: [{ id, displayOrder }] }
// ============================================================

export const reorderSiteImages = async (req, res) => {
  try {
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide an array of images to reorder",
      });
    }

    const ids = items.map((item) => item.id);

    if (
      ids.some((id) => !validText(id)) ||
      new Set(ids).size !== ids.length ||
      items.some(
        (item) =>
          !Number.isInteger(Number(item.displayOrder)) ||
          Number(item.displayOrder) < 0,
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid image reorder data",
      });
    }

    const existingImages = await prisma.siteImage.findMany({
      where: { id: { in: ids } },
      select: { id: true, section: true },
    });

    if (existingImages.length !== ids.length) {
      return res.status(404).json({
        success: false,
        message: "One or more images could not be found",
      });
    }

    const sections = new Set(existingImages.map((image) => image.section));

    if (sections.size !== 1) {
      return res.status(400).json({
        success: false,
        message: "Reorder images from one section at a time",
      });
    }

    await prisma.$transaction(
      items.map((item) =>
        prisma.siteImage.update({
          where: { id: item.id },
          data: { displayOrder: Number(item.displayOrder) },
        }),
      ),
    );

    return res.status(200).json({
      success: true,
      message: "Website images reordered successfully",
    });
  } catch (error) {
    console.error("Reorder site images error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reorder website images",
    });
  }
};

// ============================================================
// PUBLIC: GET PUBLISHED PROJECTS
// GET /website-content/projects
// ============================================================

export const getPublicProjects = async (req, res) => {
  try {
    const projects = await prisma.project.findMany({
      where: { published: true },
      orderBy: { displayOrder: "asc" },
      select: {
        projectId: true,
        title: true,
        description: true,
        imageUrl: true,
        icon: true,
        displayOrder: true,
      },
    });

    return res.status(200).json({
      success: true,
      count: projects.length,
      projects,
    });
  } catch (error) {
    console.error("Get public projects error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch projects",
    });
  }
};

// ============================================================
// ADMIN: GET ALL PROJECTS
// GET /website-content/admin/projects
// ============================================================

export const getAdminProjects = async (req, res) => {
  try {
    const projects = await prisma.project.findMany({
      orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
    });

    return res.status(200).json({
      success: true,
      count: projects.length,
      projects,
    });
  } catch (error) {
    console.error("Get admin projects error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch projects",
    });
  }
};

// ============================================================
// ADMIN: CREATE PROJECT
// POST /website-content/admin/projects
// Form fields: title, description, displayOrder, icon, image
// ============================================================

export const createProject = async (req, res) => {
  let uploadedPublicId = null;

  try {
    const { title, description, displayOrder, icon } = req.body;

    if (!validText(title) || !validText(description)) {
      return res.status(400).json({
        success: false,
        message: "Project title and description are required",
      });
    }

    if (!validProjectIcon(icon)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid project icon",
        allowedIcons: validProjectIcons,
      });
    }

    if (!req.file?.path) {
      return res.status(400).json({
        success: false,
        message: "Project image is required",
      });
    }

    const order = Number(displayOrder ?? 0);

    if (!Number.isInteger(order) || order < 0) {
      return res.status(400).json({
        success: false,
        message: "Display order must be a non-negative whole number",
      });
    }

    const imageResult = await cloudinary.uploader.upload(req.file.path, {
      folder: "samfos/projects",
    });

    uploadedPublicId = imageResult.public_id;

    const project = await prisma.project.create({
      data: {
        title: title.trim(),
        description: description.trim(),
        imageUrl: imageResult.secure_url,
        imagePublicId: imageResult.public_id,
        icon,
        displayOrder: order,
        published: false,
      },
    });

    uploadedPublicId = null;

    return res.status(201).json({
      success: true,
      message: "Project created successfully",
      project,
    });
  } catch (error) {
    console.error("Create project error:", error);

    if (uploadedPublicId) {
      await removeCloudinaryImage(uploadedPublicId);
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create project",
    });
  } finally {
    await removeLocalFile(req.file?.path);
  }
};

// ============================================================
// ADMIN: UPDATE PROJECT
// PATCH /website-content/admin/projects/:projectId
// ============================================================

export const updateProject = async (req, res) => {
  let newPublicId = null;

  try {
    const { projectId } = req.params;
    const { title, description, displayOrder, icon } = req.body;

    const existingProject = await prisma.project.findUnique({
      where: { projectId },
    });

    if (!existingProject) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    const updateData = {};

    if (title !== undefined) {
      if (!validText(title)) {
        return res.status(400).json({
          success: false,
          message: "Project title cannot be empty",
        });
      }

      updateData.title = title.trim();
    }

    if (description !== undefined) {
      if (!validText(description)) {
        return res.status(400).json({
          success: false,
          message: "Project description cannot be empty",
        });
      }

      updateData.description = description.trim();
    }

    if (displayOrder !== undefined) {
      const order = Number(displayOrder);

      if (!Number.isInteger(order) || order < 0) {
        return res.status(400).json({
          success: false,
          message: "Display order must be a non-negative whole number",
        });
      }

      updateData.displayOrder = order;
    }

    // Update the project icon only when a new icon is provided.
    if (icon !== undefined) {
      if (!validProjectIcon(icon)) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid project icon",
          allowedIcons: validProjectIcons,
        });
      }

      updateData.icon = icon;
    }

    if (req.file) {
      const imageResult = await cloudinary.uploader.upload(req.file.path, {
        folder: "samfos/projects",
      });

      newPublicId = imageResult.public_id;

      updateData.imageUrl = imageResult.secure_url;
      updateData.imagePublicId = imageResult.public_id;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide project details or a replacement image",
      });
    }

    const project = await prisma.project.update({
      where: { projectId },
      data: updateData,
    });

    if (newPublicId && existingProject.imagePublicId) {
      await removeCloudinaryImage(existingProject.imagePublicId);
    }

    newPublicId = null;

    return res.status(200).json({
      success: true,
      message: "Project updated successfully",
      project,
    });
  } catch (error) {
    console.error("Update project error:", error);

    if (newPublicId) {
      await removeCloudinaryImage(newPublicId);
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update project",
    });
  } finally {
    await removeLocalFile(req.file?.path);
  }
};

// ============================================================
// ADMIN: DELETE PROJECT
// DELETE /website-content/admin/projects/:projectId
// ============================================================

export const deleteProject = async (req, res) => {
  try {
    const { projectId } = req.params;

    const project = await prisma.project.findUnique({
      where: { projectId },
    });

    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    await prisma.project.delete({
      where: { projectId },
    });

    await removeCloudinaryImage(project.imagePublicId);

    return res.status(200).json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (error) {
    console.error("Delete project error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete project",
    });
  }
};

// ============================================================
// ADMIN: PUBLISH / UNPUBLISH PROJECT
// PATCH /website-content/admin/projects/:projectId/publish
// ============================================================

export const updateProjectPublishStatus = async (req, res) => {
  try {
    const { projectId } = req.params;
    const { published } = req.body;

    if (typeof published !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "published must be true or false",
      });
    }

    const existingProject = await prisma.project.findUnique({
      where: { projectId },
    });

    if (!existingProject) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    const project = await prisma.project.update({
      where: { projectId },
      data: { published },
    });

    return res.status(200).json({
      success: true,
      message: published
        ? "Project published successfully"
        : "Project unpublished successfully",
      project,
    });
  } catch (error) {
    console.error("Update project publish status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update project status",
    });
  }
};
