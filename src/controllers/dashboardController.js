import { prisma } from "../config/db.js";

// ============================================================
// GET ADMIN DASHBOARD STATISTICS
// ============================================================

export const getDashboardStats = async (req, res) => {
  try {
    // --------------------------------------------------------
    // TODAY'S DATE RANGE
    // --------------------------------------------------------

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const startOfTomorrow = new Date(startOfToday);
    startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);

    // --------------------------------------------------------
    // RUN DASHBOARD QUERIES TOGETHER
    // --------------------------------------------------------

    const [
      totalProducts,
      totalAdvertisements,
      publishedProducts,
      outOfStockProducts,
      lowStockProducts,
      totalOrders,
      pendingOrders,
      processingOrders,
      deliveredOrders,
      cancelledOrders,
      ordersToday,
      revenueResult,
      revenueTodayResult,
      productsSoldResult,
      productsSoldTodayResult,
      recentOrders,
    ] = await Promise.all([
      // TOTAL PRODUCTS
      prisma.product.count(),

      // TOTAL ADVERTISEMENTS
      prisma.advertisement.count(),

      // PUBLISHED PRODUCTS
      prisma.product.count({
        where: {
          published: true,
        },
      }),

      // OUT OF STOCK PRODUCTS
      prisma.product.count({
        where: {
          stockQuantity: 0,
        },
      }),

      // LOW STOCK PRODUCTS (1 - 5 items remaining)
      prisma.product.count({
        where: {
          stockQuantity: {
            gt: 0,
            lte: 5,
          },
        },
      }),

      // TOTAL ORDERS
      prisma.order.count(),

      // PENDING ORDERS
      prisma.order.count({
        where: {
          orderStatus: "PENDING_PAYMENT",
        },
      }),

      // PROCESSING ORDERS
      prisma.order.count({
        where: {
          orderStatus: "PROCESSING",
        },
      }),

      // DELIVERED ORDERS
      prisma.order.count({
        where: {
          orderStatus: "DELIVERED",
        },
      }),

      // CANCELLED ORDERS
      prisma.order.count({
        where: {
          orderStatus: "CANCELLED",
        },
      }),

      // ORDERS CREATED TODAY
      prisma.order.count({
        where: {
          createdAt: {
            gte: startOfToday,
            lt: startOfTomorrow,
          },
        },
      }),

      // TOTAL SUCCESSFUL REVENUE
      prisma.order.aggregate({
        where: {
          paymentStatus: "SUCCESS",
        },
        _sum: {
          totalAmount: true,
        },
      }),

      // TODAY'S SUCCESSFUL REVENUE
      prisma.order.aggregate({
        where: {
          paymentStatus: "SUCCESS",
          createdAt: {
            gte: startOfToday,
            lt: startOfTomorrow,
          },
        },
        _sum: {
          totalAmount: true,
        },
      }),

      // TOTAL PRODUCTS SOLD
      prisma.inventoryMovement.aggregate({
        where: {
          type: "SALE",
        },
        _sum: {
          quantity: true,
        },
      }),

      // PRODUCTS SOLD TODAY
      prisma.inventoryMovement.aggregate({
        where: {
          type: "SALE",
          createdAt: {
            gte: startOfToday,
            lt: startOfTomorrow,
          },
        },
        _sum: {
          quantity: true,
        },
      }),

      // RECENT ORDERS
      prisma.order.findMany({
        take: 5,
        orderBy: {
          createdAt: "desc",
        },
        select: {
          orderId: true,
          orderNumber: true,
          customerName: true,
          totalAmount: true,
          paymentStatus: true,
          orderStatus: true,
          createdAt: true,
          _count: {
            select: {
              items: true,
            },
          },
        },
      }),
    ]);

    // --------------------------------------------------------
    // INVENTORY MOVEMENT QUANTITIES
    // SALE movements are stored as negative numbers.
    // --------------------------------------------------------

    const productsSold = Math.abs(productsSoldResult._sum.quantity || 0);

    const productsSoldToday = Math.abs(
      productsSoldTodayResult._sum.quantity || 0,
    );

    // --------------------------------------------------------
    // REVENUE
    // --------------------------------------------------------

    const totalRevenue = revenueResult._sum.totalAmount || 0;
    const revenueToday = revenueTodayResult._sum.totalAmount || 0;

    // --------------------------------------------------------
    // RESPONSE
    // --------------------------------------------------------

    return res.status(200).json({
      success: true,

      dashboard: {
        products: {
          total: totalProducts,
          published: publishedProducts,
          lowStock: lowStockProducts,
          outOfStock: outOfStockProducts,
        },

        advertisements: {
          total: totalAdvertisements,
        },

        orders: {
          total: totalOrders,
          today: ordersToday,
          pending: pendingOrders,
          processing: processingOrders,
          delivered: deliveredOrders,
          cancelled: cancelledOrders,
        },

        sales: {
          totalRevenue: totalRevenue.toString(),
          revenueToday: revenueToday.toString(),
          productsSold,
          productsSoldToday,
        },

        recentOrders: recentOrders.map((order) => ({
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          totalAmount: order.totalAmount.toString(),
          paymentStatus: order.paymentStatus,
          orderStatus: order.orderStatus,
          numberOfItems: order._count.items,
          createdAt: order.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error("Dashboard statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch dashboard statistics",
    });
  }
};
