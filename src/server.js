import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import { config } from "dotenv";

import { connectDB, disconnectDB } from "./config/db.js";

import contactRoutes from "./routes/contactRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import advertisementRoutes from "./routes/advertisementRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import websiteContentRoutes from "./routes/websiteContentRoutes.js";

// ============================================================
// ENVIRONMENT VARIABLES./routes/paymentRoutes.js
// ============================================================

config();

// ============================================================
// DATABASE
// ============================================================

connectDB();

// ============================================================
// EXPRESS APP
// ============================================================

const app = express();

const PORT = process.env.PORT || 3001;

// ============================================================
// CORS
// ============================================================

app.use(
  cors({
    origin: ["http://localhost:3000", "https://samfos.vercel.app"],

    credentials: true,
  }),
);

// ============================================================
// JSON BODY PARSER
// ============================================================

app.use(
  express.json({
    verify: (req, res, buf) => {
      /*
       * Keep the raw Paystack webhook body
       * so we can verify the
       * x-paystack-signature.
       */
      if (req.originalUrl === "/payments/webhook") {
        req.rawBody = buf;
      }
    },
  }),
);

// ============================================================
// COOKIE PARSER
// ============================================================

app.use(cookieParser());

// ============================================================
// ROUTES
// ============================================================

// Admin authentication
app.use("/admin", adminRoutes);

// Products
app.use("/products", productRoutes);

// Orders
app.use("/orders", orderRoutes);

// Payments
app.use("/payments", paymentRoutes);

app.use("/advertisements", advertisementRoutes);

app.use("/dashboard", dashboardRoutes);

// Website content
app.use("/website-content", websiteContentRoutes);

// Contact
app.use("/contact", contactRoutes);

// ============================================================
// TEST ROUTE
// ============================================================

app.get("/samfos", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Samfos API is running",
  });
});

// ============================================================
// 404 HANDLER
// ============================================================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// ============================================================
// START SERVER
// ============================================================

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// ============================================================
// GRACEFUL SHUTDOWN HELPER
// ============================================================

const shutdown = async (exitCode = 0) => {
  server.close(async () => {
    try {
      await disconnectDB();

      console.log("Database disconnected");
    } catch (error) {
      console.error("Database disconnection error:", error);
    } finally {
      process.exit(exitCode);
    }
  });
};

// ============================================================
// UNHANDLED PROMISE REJECTION
// ============================================================

process.on("unhandledRejection", (err) => {
  console.error("Unhandled Rejection:", err);

  shutdown(1);
});

// ============================================================
// UNCAUGHT EXCEPTION
// ============================================================

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);

  shutdown(1);
});

// ============================================================
// SIGTERM
// ============================================================

process.on("SIGTERM", () => {
  console.log("SIGTERM received. Shutting down...");

  shutdown(0);
});

// ============================================================
// SIGINT
// ============================================================

process.on("SIGINT", () => {
  console.log("SIGINT received. Shutting down...");

  shutdown(0);
});
