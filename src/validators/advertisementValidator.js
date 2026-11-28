import { z } from "zod";

// ============================================================
// REUSABLE ADVERTISEMENT ID
// ============================================================

const advertisementIdParams = z.object({
  id: z.string().trim().min(1, "Advertisement ID is required"),
});

// ============================================================
// REUSABLE DESCRIPTION VALIDATION
// ============================================================

const advertisementDescription = z
  .string()
  .trim()
  .max(1000, "Advertisement description cannot exceed 1000 characters")
  .optional()
  .or(z.literal(""));

// ============================================================
// CREATE ADVERTISEMENT
// ============================================================

export const createAdvertisementSchema = z.object({
  body: z.object({
    title: z
      .string()
      .trim()
      .min(2, "Advertisement title must contain at least 2 characters")
      .max(150, "Advertisement title is too long"),

    description: advertisementDescription,

    link: z
      .string()
      .trim()
      .url("Please provide a valid advertisement link")
      .optional()
      .or(z.literal("")),

    displayOrder: z.coerce
      .number()
      .int("Display order must be a whole number")
      .min(0, "Display order cannot be negative")
      .default(0),
  }),
});

// ============================================================
// UPDATE ADVERTISEMENT
// ============================================================

export const updateAdvertisementSchema = z.object({
  params: advertisementIdParams,

  body: z
    .object({
      title: z
        .string()
        .trim()
        .min(2, "Advertisement title must contain at least 2 characters")
        .max(150, "Advertisement title is too long")
        .optional(),

      description: advertisementDescription,

      link: z
        .string()
        .trim()
        .url("Please provide a valid advertisement link")
        .optional()
        .or(z.literal("")),

      displayOrder: z.coerce
        .number()
        .int("Display order must be a whole number")
        .min(0, "Display order cannot be negative")
        .optional(),
    })
    .refine(
      (data) =>
        data.title !== undefined ||
        data.description !== undefined ||
        data.link !== undefined ||
        data.displayOrder !== undefined,
      {
        message: "Provide at least one advertisement field to update",
      },
    ),
});

// ============================================================
// UPDATE ADVERTISEMENT STATUS
// ============================================================

export const updateAdvertisementStatusSchema = z.object({
  params: advertisementIdParams,

  body: z.object({
    isActive: z.boolean({
      message: "isActive must be true or false",
    }),
  }),
});

// ============================================================
// GET / DELETE SINGLE ADVERTISEMENT
// ============================================================

export const advertisementIdSchema = z.object({
  params: advertisementIdParams,
});
