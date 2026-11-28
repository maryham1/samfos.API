import { z } from "zod";

// ============================================================
// REUSABLE SCHEMAS
// ============================================================

const productIdParams = z.object({
  productId: z.string().uuid("Invalid product ID"),
});

const productCategory = z.enum(
  ["SOLAR", "ELECTRICAL", "PLUMBING", "HVAC", "FIRE_FIGHTING"],
  {
    message: "Invalid product category",
  },
);

// ============================================================
// CREATE PRODUCT
// ============================================================

export const createProductSchema = z.object({
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, "Product name must contain at least 2 characters")
      .max(150, "Product name is too long"),

    price: z.coerce
      .number()
      .positive("Product price must be greater than 0")
      .max(1000000000, "Product price is too large"),

    description: z
      .string()
      .trim()
      .min(5, "Product description must contain at least 5 characters")
      .max(5000, "Product description is too long"),

    category: productCategory,

    stockQuantity: z.coerce
      .number()
      .int("Stock quantity must be a whole number")
      .min(0, "Stock quantity cannot be negative")
      .default(0),
  }),
});

// ============================================================
// UPDATE PRODUCT
// ============================================================

export const updateProductSchema = z.object({
  params: productIdParams,

  body: z
    .object({
      name: z
        .string()
        .trim()
        .min(2, "Product name must contain at least 2 characters")
        .max(150, "Product name is too long")
        .optional(),

      price: z.coerce
        .number()
        .positive("Product price must be greater than 0")
        .max(1000000000, "Product price is too large")
        .optional(),

      description: z
        .string()
        .trim()
        .min(5, "Product description must contain at least 5 characters")
        .max(5000, "Product description is too long")
        .optional(),

      category: productCategory.optional(),
    })
    .refine(
      (data) =>
        data.name !== undefined ||
        data.price !== undefined ||
        data.description !== undefined ||
        data.category !== undefined,
      {
        message: "Provide at least one product field to update",
      },
    ),
});

// ============================================================
// UPDATE STOCK
// ============================================================

export const updateProductStockSchema = z.object({
  params: productIdParams,

  body: z.object({
    type: z.enum(["RESTOCK", "ADJUSTMENT"], {
      message: "Stock type must be RESTOCK or ADJUSTMENT",
    }),

    quantity: z.coerce
      .number()
      .int("Quantity must be a whole number")
      .refine((value) => value !== 0, {
        message: "Quantity cannot be 0",
      }),

    reason: z
      .string()
      .trim()
      .max(500, "Reason cannot exceed 500 characters")
      .optional(),
  }),
});

// ============================================================
// PUBLISH / UNPUBLISH PRODUCT
// ============================================================

export const updateProductPublishStatusSchema = z.object({
  params: productIdParams,

  body: z.object({
    published: z.boolean({
      message: "published must be true or false",
    }),
  }),
});

// ============================================================
// PRODUCT ID
// ============================================================

export const productIdSchema = z.object({
  params: productIdParams,
});
