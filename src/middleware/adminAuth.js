import jwt from "jsonwebtoken";
import { prisma } from "../config/db.js";

export const protectAdmin = async (req, res, next) => {
  try {
    const token = req.cookies.admin_token;

    // TEMPORARY AUTHENTICATION DEBUG
    console.log("ADMIN TOKEN RECEIVED:", Boolean(req.cookies?.admin_token));

    if (!token) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const admin = await prisma.admin.findUnique({
      where: {
        id: decoded.id,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });

    if (!admin) {
      return res.status(401).json({
        message: "Admin account no longer exists",
      });
    }

    // Attach admin to request
    req.admin = admin;

    next();
  } catch (error) {
    console.error("Admin authentication error:", error);

    return res.status(401).json({
      message: "Invalid or expired authentication token",
    });
  }
};
