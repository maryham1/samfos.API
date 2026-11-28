import cloudinary from "../config/cloudinary.js";
import { prisma } from "../config/db.js";
import { unlink } from "node:fs/promises";

// ============================================================
// CONSTANTS AND HELPERS
// ============================================================

const allowedCategories = [
  "SOLAR",
  "ELECTRICAL",
  "PLUMBING",
  "HVAC",
  "FIRE_FIGHTING",
];

const allowedStockTypes = ["RESTOCK", "ADJUSTMENT"];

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

const isValidPrice = (price) => {
  const value = Number(price);
  return Number.isFinite(value) && value > 0;
};

const isValidStock = (quantity) => {
  const value = Number(quantity);
  return Number.isInteger(value) && value >= 0;
};

const findActiveProduct = async (productId) => {
  return prisma.product.findFirst({
    where: {
      productId,
      isDeleted: false,
    },
  });
};

// ============================================================
// CREATE PRODUCT
// ============================================================

export const createProduct = async (req, res) => {
  let uploadedImagePublicId = null;

  try {
    const { name, price, description, category, stockQuantity } = req.body;

    // Validate required fields
    if (
      typeof name !== "string" ||
      !name.trim() ||
      price === undefined ||
      price === "" ||
      typeof description !== "string" ||
      !description.trim() ||
      !category ||
      stockQuantity === undefined ||
      stockQuantity === ""
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required product fields",
      });
    }

    // Product image is required
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Product image is required",
      });
    }

    // Validate price
    if (!isValidPrice(price)) {
      return res.status(400).json({
        success: false,
        message: "Price must be greater than 0",
      });
    }

    // Validate stock
    if (!isValidStock(stockQuantity)) {
      return res.status(400).json({
        success: false,
        message: "Stock quantity must be 0 or greater",
      });
    }

    // Validate category
    if (!allowedCategories.includes(category)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product category",
      });
    }

    if (!req.file.path) {
      return res.status(400).json({
        success: false,
        message: "Uploaded product image could not be located",
      });
    }

    const productPrice = Number(price);
    const quantity = Number(stockQuantity);

    // Upload image to Cloudinary
    const imageResult = await cloudinary.uploader.upload(req.file.path, {
      folder: "samfos/products",
    });

    uploadedImagePublicId = imageResult.public_id;

    const availability = quantity > 0 ? "IN_STOCK" : "OUT_OF_STOCK";

    // Create product and initial inventory movement together
    const product = await prisma.$transaction(async (tx) => {
      const newProduct = await tx.product.create({
        data: {
          name: name.trim(),
          productImage: imageResult.secure_url,
          productImagePublicId: imageResult.public_id,
          price: productPrice,
          description: description.trim(),
          category,
          stockQuantity: quantity,
          availability,
          published: false,
          isDeleted: false,
        },
      });

      if (quantity > 0) {
        await tx.inventoryMovement.create({
          data: {
            productId: newProduct.productId,
            type: "INITIAL_STOCK",
            quantity,
            reason: "Initial stock when product was created",
          },
        });
      }

      return newProduct;
    });

    uploadedImagePublicId = null;

    return res.status(201).json({
      success: true,
      message: "Product created successfully",
      product,
    });
  } catch (error) {
    console.error("Create product error:", error);

    // Remove Cloudinary image if database creation failed
    if (uploadedImagePublicId) {
      try {
        await cloudinary.uploader.destroy(uploadedImagePublicId);
      } catch (cloudinaryError) {
        console.error("Unable to clean up Cloudinary image:", cloudinaryError);
      }
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create product",
    });
  } finally {
    await removeLocalFile(req.file?.path);
  }
};

// ============================================================
// GET ALL PRODUCTS - ADMIN
// ============================================================

export const getAdminProducts = async (req, res) => {
  try {
    const products = await prisma.product.findMany({
      where: {
        isDeleted: false,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      count: products.length,
      products,
    });
  } catch (error) {
    console.error("Get admin products error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch products",
    });
  }
};

// ============================================================
// GET SINGLE PRODUCT - ADMIN
// ============================================================

export const getProductById = async (req, res) => {
  try {
    const { productId } = req.params;

    const product = await findActiveProduct(productId);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      product,
    });
  } catch (error) {
    console.error("Get product by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch product",
    });
  }
};

// ============================================================
// UPDATE PRODUCT INFORMATION
// ============================================================

export const updateProduct = async (req, res) => {
  let newImagePublicId = null;

  try {
    const { productId } = req.params;
    const { name, price, description, category } = req.body;

    const existingProduct = await findActiveProduct(productId);

    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const updateData = {};

    // Update name
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Product name cannot be empty",
        });
      }

      updateData.name = name.trim();
    }

    // Update description
    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim()) {
        return res.status(400).json({
          success: false,
          message: "Product description cannot be empty",
        });
      }

      updateData.description = description.trim();
    }

    // Update price
    if (price !== undefined) {
      if (!isValidPrice(price)) {
        return res.status(400).json({
          success: false,
          message: "Price must be greater than 0",
        });
      }

      updateData.price = Number(price);
    }

    // Update category
    if (category !== undefined) {
      if (!allowedCategories.includes(category)) {
        return res.status(400).json({
          success: false,
          message: "Invalid product category",
        });
      }

      updateData.category = category;
    }

    // Upload replacement image if provided
    if (req.file) {
      if (!req.file.path) {
        return res.status(400).json({
          success: false,
          message: "Uploaded product image could not be located",
        });
      }

      const imageResult = await cloudinary.uploader.upload(req.file.path, {
        folder: "samfos/products",
      });

      newImagePublicId = imageResult.public_id;

      updateData.productImage = imageResult.secure_url;
      updateData.productImagePublicId = imageResult.public_id;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No product information was provided for update",
      });
    }

    // Update only an active product
    const result = await prisma.product.updateMany({
      where: {
        productId,
        isDeleted: false,
      },
      data: updateData,
    });

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const updatedProduct = await prisma.product.findUnique({
      where: {
        productId,
      },
    });

    // Database update succeeded; remove old image
    if (req.file && existingProduct.productImagePublicId) {
      try {
        await cloudinary.uploader.destroy(existingProduct.productImagePublicId);
      } catch (cloudinaryError) {
        console.error(
          "Unable to delete old Cloudinary image:",
          cloudinaryError,
        );
      }
    }

    newImagePublicId = null;

    return res.status(200).json({
      success: true,
      message: "Product updated successfully",
      product: updatedProduct,
    });
  } catch (error) {
    console.error("Update product error:", error);

    // Remove newly uploaded image if update failed
    if (newImagePublicId) {
      try {
        await cloudinary.uploader.destroy(newImagePublicId);
      } catch (cloudinaryError) {
        console.error(
          "Unable to clean up new Cloudinary image:",
          cloudinaryError,
        );
      }
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update product",
    });
  } finally {
    await removeLocalFile(req.file?.path);
  }
};

// ============================================================
// UPDATE PRODUCT STOCK
// ============================================================

export const updateProductStock = async (req, res) => {
  try {
    const { productId } = req.params;
    const { type, quantity, reason } = req.body;

    if (!allowedStockTypes.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Inventory type must be RESTOCK or ADJUSTMENT",
      });
    }

    const stockAmount = Number(quantity);

    if (!Number.isInteger(stockAmount) || stockAmount === 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be a non-zero whole number",
      });
    }

    if (type === "RESTOCK" && stockAmount < 1) {
      return res.status(400).json({
        success: false,
        message: "Restock quantity must be greater than 0",
      });
    }

    const updatedProduct = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: {
          productId,
          isDeleted: false,
        },
      });

      if (!product) {
        return null;
      }

      const newStock = product.stockQuantity + stockAmount;

      if (newStock < 0) {
        throw new Error("STOCK_CANNOT_BE_NEGATIVE");
      }

      const updated = await tx.product.update({
        where: {
          productId,
        },
        data: {
          stockQuantity: newStock,
          availability: newStock > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
        },
      });

      await tx.inventoryMovement.create({
        data: {
          productId,
          type,
          quantity: stockAmount,
          reason:
            typeof reason === "string" && reason.trim()
              ? reason.trim()
              : type === "RESTOCK"
                ? "Product restocked"
                : "Manual stock adjustment",
        },
      });

      return updated;
    });

    if (!updatedProduct) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product stock updated successfully",
      product: updatedProduct,
    });
  } catch (error) {
    if (error.message === "STOCK_CANNOT_BE_NEGATIVE") {
      return res.status(400).json({
        success: false,
        message: "Stock quantity cannot go below 0",
      });
    }

    console.error("Update product stock error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update product stock",
    });
  }
};

// ============================================================
// GET PRODUCT INVENTORY HISTORY
// ============================================================

// History remains accessible for soft-deleted products
// so administrators can retain their audit records.

export const getProductInventoryHistory = async (req, res) => {
  try {
    const { productId } = req.params;

    const product = await prisma.product.findUnique({
      where: {
        productId,
      },
      select: {
        productId: true,
        name: true,
        stockQuantity: true,
        availability: true,
        isDeleted: true,
        deletedAt: true,
      },
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const movements = await prisma.inventoryMovement.findMany({
      where: {
        productId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      product,
      count: movements.length,
      movements,
    });
  } catch (error) {
    console.error("Get inventory history error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch inventory history",
    });
  }
};

// ============================================================
// PUBLISH / UNPUBLISH PRODUCT
// ============================================================

export const updateProductPublishStatus = async (req, res) => {
  try {
    const { productId } = req.params;
    const { published } = req.body;

    if (typeof published !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Published must be true or false",
      });
    }

    const result = await prisma.product.updateMany({
      where: {
        productId,
        isDeleted: false,
      },
      data: {
        published,
      },
    });

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const product = await prisma.product.findUnique({
      where: {
        productId,
      },
    });

    return res.status(200).json({
      success: true,
      message: published
        ? "Product published successfully"
        : "Product unpublished successfully",
      product,
    });
  } catch (error) {
    console.error("Update product publish status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update product publish status",
    });
  }
};

// ============================================================
// DELETE PRODUCT - SOFT DELETE
// ============================================================

// Preserves order records and inventory history.
// Does not physically delete the product or its image.

export const deleteProduct = async (req, res) => {
  try {
    const { productId } = req.params;

    const result = await prisma.product.updateMany({
      where: {
        productId,
        isDeleted: false,
      },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        published: false,
      },
    });

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found or already deleted",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully",
    });
  } catch (error) {
    console.error("Delete product error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete product",
    });
  }
};

// ============================================================
// GET ALL PUBLIC PRODUCTS
// ============================================================

export const getProducts = async (req, res) => {
  try {
    const { category } = req.query;

    if (
      category &&
      (typeof category !== "string" || !allowedCategories.includes(category))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid product category",
      });
    }

    const products = await prisma.product.findMany({
      where: {
        published: true,
        isDeleted: false,

        ...(category && {
          category,
        }),
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.status(200).json({
      success: true,
      count: products.length,
      products,
    });
  } catch (error) {
    console.error("Get public products error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch products",
    });
  }
};

// ============================================================
// GET SINGLE PUBLIC PRODUCT
// ============================================================

export const getPublicProductById = async (req, res) => {
  try {
    const { productId } = req.params;

    const product = await prisma.product.findFirst({
      where: {
        productId,
        published: true,
        isDeleted: false,
      },
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      product,
    });
  } catch (error) {
    console.error("Get public product by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch product",
    });
  }
};
