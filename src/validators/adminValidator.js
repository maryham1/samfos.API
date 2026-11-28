import { z } from "zod";

// ============================================================
// ADMIN LOGIN VALIDATION
// ============================================================

export const loginAdminSchema = z.object({
  body: z.object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),

    password: z
      .string()
      .min(1, "Password is required")
      .max(128, "Password is too long"),
  }),
});

// ============================================================
// ADMIN REGISTRATION VALIDATION
// ============================================================

export const registerAdminSchema = z.object({
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, "Name must contain at least 2 characters")
      .max(100, "Name is too long"),

    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),

    password: z
      .string()
      .min(8, "Password must contain at least 8 characters")
      .max(128, "Password is too long")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter")
      .regex(/[0-9]/, "Password must contain at least one number")
      .regex(
        /[^A-Za-z0-9]/,
        "Password must contain at least one special character",
      ),

    role: z.enum(["ADMIN", "STAFF"]).default("ADMIN"),
  }),
});

// ============================================================
// FORGOT PASSWORD VALIDATION
// ============================================================

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
  }),
});

// ============================================================
// RESET PASSWORD VALIDATION
// ============================================================

const strongPassword = z
  .string()
  .min(8, "Password must contain at least 8 characters")
  .max(128, "Password is too long")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(
    /[^A-Za-z0-9]/,
    "Password must contain at least one special character",
  );

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(1, "Reset token is required"),
    password: strongPassword,
  }),
});

// ============================================================
// CHANGE PASSWORD VALIDATION
// ============================================================

export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z
        .string()
        .min(1, "Current password is required")
        .max(128, "Password is too long"),

      newPassword: strongPassword,
    })
    .refine((data) => data.currentPassword !== data.newPassword, {
      message: "Your new password must be different from your current password",
      path: ["newPassword"],
    }),
});
