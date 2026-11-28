import { prisma } from "../config/db.js";

// ============================================================
// UPDATE ADMIN ACCOUNT
// ============================================================

export const updateAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, role } = req.body;

    if (!name?.trim() || !email?.trim() || !role) {
      return res.status(400).json({
        success: false,
        message: "Name, email and role are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Only ADMIN and STAFF roles can be assigned here.
    if (!["ADMIN", "STAFF"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid admin role",
      });
    }

    const existingAdmin = await prisma.admin.findUnique({
      where: { id },
    });

    if (!existingAdmin) {
      return res.status(404).json({
        success: false,
        message: "Admin account not found",
      });
    }

    // Protect SUPER_ADMIN accounts.
    if (existingAdmin.role === "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "SUPER_ADMIN accounts cannot be edited here",
      });
    }

    // Check whether another account already uses this email.
    const emailInUse = await prisma.admin.findFirst({
      where: {
        email: normalizedEmail,
        NOT: { id },
      },
    });

    if (emailInUse) {
      return res.status(409).json({
        success: false,
        message: "This email is already being used by another admin",
      });
    }

    const updatedAdmin = await prisma.admin.update({
      where: { id },
      data: {
        name: name.trim(),
        email: normalizedEmail,
        role,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Admin account updated successfully",
      admin: updatedAdmin,
    });
  } catch (error) {
    console.error("Update admin error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update admin account",
    });
  }
};

// ============================================================
// DELETE ADMIN ACCOUNT
// ============================================================

export const deleteAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    // Prevent an admin from deleting their own account.
    if (req.admin.id === id) {
      return res.status(400).json({
        success: false,
        message: "You cannot delete your own account",
      });
    }

    const admin = await prisma.admin.findUnique({
      where: { id },
    });

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin account not found",
      });
    }

    // Protect SUPER_ADMIN accounts.
    if (admin.role === "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "SUPER_ADMIN accounts cannot be deleted here",
      });
    }

    await prisma.admin.delete({
      where: { id },
    });

    return res.status(200).json({
      success: true,
      message: "Admin account deleted successfully",
    });
  } catch (error) {
    console.error("Delete admin error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete admin account",
    });
  }
};

// ============================================================
// GET ALL ADMINS
// ============================================================

export const getAllAdmins = async (req, res) => {
  try {
    const admins = await prisma.admin.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      count: admins.length,
      admins,
    });
  } catch (error) {
    console.error("Get all admins error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve admin accounts",
    });
  }
};
