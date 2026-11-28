import { z } from "zod";

const orderItemSchema = z.object({
  productId: z.string().trim().min(1, "Product ID is required"),

  quantity: z.coerce
    .number()
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1")
    .max(100, "Quantity cannot exceed 100"),
});

export const createOrderSchema = z.object({
  body: z.object({
    customerName: z
      .string()
      .trim()
      .min(2, "Customer name must contain at least 2 characters")
      .max(100, "Customer name is too long"),

    customerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),

    customerPhone: z
      .string()
      .trim()
      .min(7, "Please provide a valid phone number")
      .max(20, "Phone number is too long")
      .regex(/^\+?[0-9\s()-]+$/, "Please provide a valid phone number"),

    deliveryAddress: z
      .string()
      .trim()
      .min(5, "Please provide a valid delivery address")
      .max(300, "Delivery address is too long"),

    city: z
      .string()
      .trim()
      .min(2, "City is required")
      .max(100, "City is too long"),

    state: z
      .string()
      .trim()
      .min(2, "State is required")
      .max(100, "State is too long"),

    deliveryNote: z
      .string()
      .trim()
      .max(500, "Delivery note cannot exceed 500 characters")
      .optional(),

    items: z
      .array(orderItemSchema)
      .min(1, "Your cart cannot be empty")
      .max(50, "Too many products in one order"),
  }),
});

export const trackOrderSchema = z.object({
  body: z.object({
    orderNumber: z.string().trim().min(1, "Order number is required"),

    trackingToken: z.string().trim().min(1, "Tracking token is required"),
  }),
});

export const updateOrderStatusSchema = z.object({
  params: z.object({
    orderId: z.string().uuid("Invalid order ID"),
  }),

  body: z.object({
    status: z.enum([
      "PENDING_PAYMENT",
      "PAID",
      "PROCESSING",
      "READY_FOR_DELIVERY",
      "SHIPPED",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ]),

    note: z
      .string()
      .trim()
      .max(500, "Note cannot exceed 500 characters")
      .optional(),

    location: z.string().trim().max(200, "Location is too long").optional(),
  }),
});
