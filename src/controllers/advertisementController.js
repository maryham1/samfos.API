import fs from "fs";

import cloudinary from "../config/cloudinary.js";
import { prisma } from "../config/db.js";

// ============================================================
// HELPER - DELETE LOCAL TEMP FILE
// ============================================================

const deleteLocalFile = (filePath) => {
  if (!filePath) return;

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (error) {
    console.error("Unable to delete temporary file:", error);
  }
};

// ============================================================
// CREATE ADVERTISEMENT - ADMIN
// ============================================================

export const createAdvertisement = async (req, res) => {
  let uploadedImagePublicId = null;

  try {
    const { title, description, link, displayOrder } = req.body;

    // --------------------------------------------------------
    // VALIDATE TITLE
    // --------------------------------------------------------

    if (!title?.trim()) {
      if (req.file?.path) {
        deleteLocalFile(req.file.path);
      }

      return res.status(400).json({
        success: false,
        message: "Advertisement title is required",
      });
    }

    // --------------------------------------------------------
    // VALIDATE IMAGE
    // --------------------------------------------------------

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Advertisement image is required",
      });
    }

    // --------------------------------------------------------
    // VALIDATE DISPLAY ORDER
    // --------------------------------------------------------

    const order =
      displayOrder === undefined || displayOrder === ""
        ? 0
        : Number(displayOrder);

    if (!Number.isInteger(order) || order < 0) {
      deleteLocalFile(req.file.path);

      return res.status(400).json({
        success: false,
        message: "Display order must be a non-negative integer",
      });
    }

    // --------------------------------------------------------
    // UPLOAD IMAGE TO CLOUDINARY
    // --------------------------------------------------------

    const uploadedImage = await cloudinary.uploader.upload(req.file.path, {
      folder: "samfos/advertisements",
    });

    uploadedImagePublicId = uploadedImage.public_id;

    // Remove local temporary file
    deleteLocalFile(req.file.path);

    // --------------------------------------------------------
    // CREATE ADVERTISEMENT
    // --------------------------------------------------------

    const advertisement = await prisma.advertisement.create({
      data: {
        title: title.trim(),

        description: description?.trim() || null,

        imageUrl: uploadedImage.secure_url,

        imagePublicId: uploadedImage.public_id,

        link: link?.trim() || null,

        displayOrder: order,

        isActive: true,
      },
    });

    return res.status(201).json({
      success: true,

      message: "Advertisement created successfully",

      advertisement,
    });
  } catch (error) {
    console.error("Create advertisement error:", error);

    // --------------------------------------------------------
    // CLEAN LOCAL TEMP FILE
    // --------------------------------------------------------

    if (req.file?.path) {
      deleteLocalFile(req.file.path);
    }

    // --------------------------------------------------------
    // CLEAN CLOUDINARY IF DATABASE FAILED
    // --------------------------------------------------------

    if (uploadedImagePublicId) {
      try {
        await cloudinary.uploader.destroy(uploadedImagePublicId);
      } catch (cloudinaryError) {
        console.error("Cloudinary cleanup error:", cloudinaryError);
      }
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create advertisement",
    });
  }
};

// ============================================================
// GET ALL ADVERTISEMENTS - ADMIN
// ============================================================

export const getAdminAdvertisements = async (req, res) => {
  try {
    const advertisements = await prisma.advertisement.findMany({
      orderBy: [
        {
          displayOrder: "asc",
        },
        {
          createdAt: "desc",
        },
      ],
    });

    return res.status(200).json({
      success: true,

      count: advertisements.length,

      advertisements,
    });
  } catch (error) {
    console.error("Get advertisements error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch advertisements",
    });
  }
};

// ============================================================
// GET SINGLE ADVERTISEMENT - ADMIN
// ============================================================

export const getAdvertisementById = async (req, res) => {
  try {
    const { id } = req.params;

    const advertisement = await prisma.advertisement.findUnique({
      where: {
        id,
      },
    });

    if (!advertisement) {
      return res.status(404).json({
        success: false,
        message: "Advertisement not found",
      });
    }

    return res.status(200).json({
      success: true,
      advertisement,
    });
  } catch (error) {
    console.error("Get advertisement error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch advertisement",
    });
  }
};

// ============================================================
// UPDATE ADVERTISEMENT - ADMIN
// ============================================================

export const updateAdvertisement = async (req, res) => {
  let newImagePublicId = null;

  try {
    const { id } = req.params;

    const { title, description, link, displayOrder } = req.body;

    // --------------------------------------------------------
    // FIND EXISTING ADVERTISEMENT
    // --------------------------------------------------------

    const advertisement = await prisma.advertisement.findUnique({
      where: {
        id,
      },
    });

    if (!advertisement) {
      if (req.file?.path) {
        deleteLocalFile(req.file.path);
      }

      return res.status(404).json({
        success: false,
        message: "Advertisement not found",
      });
    }

    const updateData = {};

    // --------------------------------------------------------
    // UPDATE TITLE
    // --------------------------------------------------------

    if (title !== undefined) {
      if (!title?.trim()) {
        if (req.file?.path) {
          deleteLocalFile(req.file.path);
        }

        return res.status(400).json({
          success: false,
          message: "Advertisement title cannot be empty",
        });
      }

      updateData.title = title.trim();
    }

    // --------------------------------------------------------
    // UPDATE DESCRIPTION
    // --------------------------------------------------------

    if (description !== undefined) {
      updateData.description = description?.trim() || null;
    }

    // --------------------------------------------------------
    // UPDATE LINK
    // --------------------------------------------------------

    if (link !== undefined) {
      updateData.link = link?.trim() || null;
    }

    // --------------------------------------------------------
    // UPDATE DISPLAY ORDER
    // --------------------------------------------------------

    if (displayOrder !== undefined) {
      const order = Number(displayOrder);

      if (!Number.isInteger(order) || order < 0) {
        if (req.file?.path) {
          deleteLocalFile(req.file.path);
        }

        return res.status(400).json({
          success: false,
          message: "Display order must be a non-negative integer",
        });
      }

      updateData.displayOrder = order;
    }

    // --------------------------------------------------------
    // UPLOAD NEW IMAGE IF PROVIDED
    // --------------------------------------------------------

    if (req.file) {
      const uploadedImage = await cloudinary.uploader.upload(req.file.path, {
        folder: "samfos/advertisements",
      });

      // Remove local temporary image
      deleteLocalFile(req.file.path);

      newImagePublicId = uploadedImage.public_id;

      updateData.imageUrl = uploadedImage.secure_url;

      updateData.imagePublicId = uploadedImage.public_id;
    }

    // --------------------------------------------------------
    // CHECK IF THERE IS SOMETHING TO UPDATE
    // --------------------------------------------------------

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No advertisement changes were provided",
      });
    }

    // --------------------------------------------------------
    // UPDATE DATABASE
    // --------------------------------------------------------

    const updatedAdvertisement = await prisma.advertisement.update({
      where: {
        id,
      },

      data: updateData,
    });

    // --------------------------------------------------------
    // DELETE OLD CLOUDINARY IMAGE
    // --------------------------------------------------------

    /*
     * Only delete the old image after
     * the database update succeeds.
     */

    if (req.file && advertisement.imagePublicId) {
      try {
        await cloudinary.uploader.destroy(advertisement.imagePublicId);
      } catch (cloudinaryError) {
        /*
         * Do not fail the whole request.
         *
         * The advertisement was already
         * successfully updated.
         */

        console.error(
          "Unable to delete old advertisement image:",
          cloudinaryError,
        );
      }
    }

    return res.status(200).json({
      success: true,

      message: "Advertisement updated successfully",

      advertisement: updatedAdvertisement,
    });
  } catch (error) {
    console.error("Update advertisement error:", error);

    // --------------------------------------------------------
    // CLEAN LOCAL TEMP FILE
    // --------------------------------------------------------

    if (req.file?.path) {
      deleteLocalFile(req.file.path);
    }

    // --------------------------------------------------------
    // CLEAN NEW CLOUDINARY IMAGE IF DATABASE UPDATE FAILED
    // --------------------------------------------------------

    if (newImagePublicId) {
      try {
        await cloudinary.uploader.destroy(newImagePublicId);
      } catch (cloudinaryError) {
        console.error("Cloudinary cleanup error:", cloudinaryError);
      }
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update advertisement",
    });
  }
};

// ============================================================
// ACTIVATE / DEACTIVATE ADVERTISEMENT - ADMIN
// ============================================================

export const updateAdvertisementStatus = async (req, res) => {
  try {
    const { id } = req.params;

    const { isActive } = req.body;

    // --------------------------------------------------------
    // VALIDATE STATUS
    // --------------------------------------------------------

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    // --------------------------------------------------------
    // FIND ADVERTISEMENT
    // --------------------------------------------------------

    const advertisement = await prisma.advertisement.findUnique({
      where: {
        id,
      },
    });

    if (!advertisement) {
      return res.status(404).json({
        success: false,
        message: "Advertisement not found",
      });
    }

    // --------------------------------------------------------
    // UPDATE STATUS
    // --------------------------------------------------------

    const updatedAdvertisement = await prisma.advertisement.update({
      where: {
        id,
      },

      data: {
        isActive,
      },
    });

    return res.status(200).json({
      success: true,

      message: isActive
        ? "Advertisement activated successfully"
        : "Advertisement deactivated successfully",

      advertisement: updatedAdvertisement,
    });
  } catch (error) {
    console.error("Update advertisement status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update advertisement status",
    });
  }
};

// ============================================================
// DELETE ADVERTISEMENT - SUPER ADMIN
// ============================================================

export const deleteAdvertisement = async (req, res) => {
  try {
    const { id } = req.params;

    // --------------------------------------------------------
    // FIND ADVERTISEMENT
    // --------------------------------------------------------

    const advertisement = await prisma.advertisement.findUnique({
      where: {
        id,
      },
    });

    if (!advertisement) {
      return res.status(404).json({
        success: false,
        message: "Advertisement not found",
      });
    }

    // --------------------------------------------------------
    // DELETE FROM DATABASE
    // --------------------------------------------------------

    await prisma.advertisement.delete({
      where: {
        id,
      },
    });

    // --------------------------------------------------------
    // DELETE IMAGE FROM CLOUDINARY
    // --------------------------------------------------------

    if (advertisement.imagePublicId) {
      try {
        await cloudinary.uploader.destroy(advertisement.imagePublicId);
      } catch (cloudinaryError) {
        /*
         * Database record has already been
         * deleted, so don't fail the whole
         * request if Cloudinary cleanup fails.
         */

        console.error(
          "Unable to delete advertisement image from Cloudinary:",
          cloudinaryError,
        );
      }
    }

    return res.status(200).json({
      success: true,

      message: "Advertisement deleted successfully",
    });
  } catch (error) {
    console.error("Delete advertisement error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete advertisement",
    });
  }
};

// ============================================================
// GET ACTIVE ADVERTISEMENTS - PUBLIC
// ============================================================

export const getAdvertisements = async (req, res) => {
  try {
    const advertisements = await prisma.advertisement.findMany({
      where: {
        isActive: true,
      },

      select: {
        id: true,
        title: true,
        description: true,
        imageUrl: true,
        link: true,
        displayOrder: true,
        isActive: true, // Important: Include this field
      },

      orderBy: [
        {
          displayOrder: "asc",
        },
        {
          createdAt: "desc",
        },
      ],
    });

    return res.status(200).json({
      success: true,
      count: advertisements.length,
      advertisements,
    });
  } catch (error) {
    console.error("Get public advertisements error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch advertisements",
    });
  }
};
