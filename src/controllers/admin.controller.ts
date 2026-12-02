import { Request, Response } from "express";
import mongoose from "mongoose";
import { AuthenticatedRequest } from "../middleware/auth.js";
import { Product } from "../models/Product.js";
import { Category } from "../models/Category.js";
import { Order } from "../models/Order.js";
import { User } from "../models/User.js";
import { Coupon } from "../models/Coupon.js";
import { HomepageCMS } from "../models/HomepageCMS.js";
import { StoreSetting } from "../models/StoreSetting.js";
import { Review } from "../models/Review.js";
import { ChatMessage } from "../models/ChatMessage.js";
import { slugify } from "../utils/helpers.js";

// 1. Dashboard Metrics
export async function getDashboardMetrics(_req: Request, res: Response): Promise<void> {
  const orders = await Order.find().sort({ createdAt: -1 }).lean();
  const products = await Product.find().lean();
  const categories = await Category.find().lean();
  const customers = await User.find({ role: "customer" }).lean();

  let totalRevenue = 0;
  let pendingOrders = 0;
  let deliveredOrders = 0;
  let processingOrders = 0;

  orders.forEach((o) => {
    if (o.orderStatus !== "cancelled") {
      totalRevenue += o.total || 0;
    }
    if (o.orderStatus === "pending") pendingOrders++;
    if (o.orderStatus === "delivered") deliveredOrders++;
    if (o.orderStatus === "processing") processingOrders++;
  });

  const lowStockProducts = products.filter(
    (p) => p.stock <= (p.lowStockThreshold || 5)
  );

  res.status(200).json({
    success: true,
    data: {
      totalRevenue,
      totalOrders: orders.length,
      pendingOrders,
      deliveredOrders,
      processingOrders,
      totalCustomers: customers.length,
      totalProducts: products.length,
      totalCategories: categories.length,
      lowStockCount: lowStockProducts.length,
      lowStockProducts: lowStockProducts.slice(0, 5),
      recentOrders: orders.slice(0, 8),
    },
  });
}

// 2. Product Management
export async function getAllProductsAdmin(_req: Request, res: Response): Promise<void> {
  const products = await Product.find()
    .populate("categoryId", "name slug")
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({ success: true, data: products });
}

export async function createProductAdmin(req: Request, res: Response): Promise<void> {
  const data = req.body;
  const slug = data.slug || slugify(data.name);

  const product = await Product.create({
    ...data,
    slug,
  });

  res.status(201).json({
    success: true,
    message: "Artisan product created successfully.",
    data: product,
  });
}

export async function updateProductAdmin(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  const updated = await Product.findOneAndUpdate(
    {
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { slug: id },
        { sku: id },
      ],
    },
    req.body,
    { new: true }
  );

  if (!updated) {
    res.status(404).json({ success: false, error: "Product not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: "Product updated successfully.",
    data: updated,
  });
}

export async function deleteProductAdmin(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  const deleted = await Product.findOneAndDelete({
    $or: [
      ...(isObjectId ? [{ _id: id }] : []),
      { slug: id },
      { sku: id },
    ],
  });

  if (!deleted) {
    res.status(404).json({ success: false, error: "Product not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: "Product removed from catalog.",
  });
}

// 3. Category Management
export async function getAllCategoriesAdmin(_req: Request, res: Response): Promise<void> {
  const categories = await Category.find().sort({ displayOrder: 1 }).lean();
  res.status(200).json({ success: true, data: categories });
}

export async function createCategoryAdmin(req: Request, res: Response): Promise<void> {
  const data = req.body;
  const slug = data.slug || slugify(data.name);

  const category = await Category.create({
    ...data,
    slug,
  });

  res.status(201).json({
    success: true,
    message: "Category established.",
    data: category,
  });
}

export async function updateCategoryAdmin(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const isObjectId = mongoose.Types.ObjectId.isValid(id);
  const updated = await Category.findOneAndUpdate(
    {
      $or: [
        ...(isObjectId ? [{ _id: id }] : []),
        { slug: id },
      ],
    },
    req.body,
    { new: true }
  );

  if (!updated) {
    res.status(404).json({ success: false, error: "Category not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: "Category updated.",
    data: updated,
  });
}

// 4. Order Management
export async function getAllOrdersAdmin(req: Request, res: Response): Promise<void> {
  const { status } = req.query;
  const filter: any = {};
  if (status && status !== "all") {
    filter.orderStatus = status;
  }

  const orders = await Order.find(filter).sort({ createdAt: -1 }).lean();
  res.status(200).json({ success: true, data: orders });
}

export async function updateOrderStatusAdmin(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { id } = req.params;
  const { status, note, courierName, trackingNumber, trackingUrl, estimatedDelivery } = req.body;

  const isObjectId = /^[0-9a-fA-F]{24}$/.test(id);
  const order = await Order.findOne({
    $or: [
      { orderNumber: id },
      ...(isObjectId ? [{ _id: id }] : []),
    ],
  });

  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  if (status) {
    order.orderStatus = status;
  }
  if (courierName !== undefined) {
    order.courierName = courierName;
  }
  if (trackingNumber !== undefined) {
    order.trackingNumber = trackingNumber;
  }
  if (trackingUrl !== undefined) {
    order.trackingUrl = trackingUrl;
  }
  if (estimatedDelivery !== undefined) {
    order.estimatedDelivery = estimatedDelivery;
  }

  const effectiveStatus = status || order.orderStatus;
  const historyNote =
    note ||
    (trackingNumber
      ? `Dispatched with ${courierName || "Courier"} (Tracking: ${trackingNumber})`
      : `Status updated to ${effectiveStatus}`);

  order.statusHistory.push({
    status: effectiveStatus,
    note: historyNote,
    updatedAt: new Date(),
    updatedBy: req.user?.name || "Admin Studio",
  });

  await order.save();

  res.status(200).json({
    success: true,
    message: `Order status advanced to ${order.orderStatus}`,
    data: order,
  });
}

export async function deleteOrderAdmin(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const isObjectId = mongoose.Types.ObjectId.isValid(id);

  const deleted = await Order.findOneAndDelete({
    $or: [{ orderNumber: id }, ...(isObjectId ? [{ _id: id }] : [])],
  });

  if (!deleted) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: `Order #${deleted.orderNumber} permanently deleted.`,
    data: deleted,
  });
}

export async function bulkDeleteOrdersAdmin(req: Request, res: Response): Promise<void> {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ success: false, error: "Order IDs array is required." });
    return;
  }

  const validObjectIds = ids
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  const result = await Order.deleteMany({
    $or: [{ _id: { $in: validObjectIds } }, { orderNumber: { $in: ids.map(String) } }],
  });

  res.status(200).json({
    success: true,
    message: `${result.deletedCount || 0} order(s) permanently deleted.`,
    deletedCount: result.deletedCount || 0,
  });
}

// 5. Homepage CMS
export async function getHomepageCMSAdmin(_req: Request, res: Response): Promise<void> {
  let cms: any = await HomepageCMS.findOne().lean();
  if (!cms) {
    cms = await HomepageCMS.create({});
  }
  res.status(200).json({ success: true, data: cms });
}

export async function updateHomepageCMSAdmin(req: Request, res: Response): Promise<void> {
  const cms = await HomepageCMS.findOneAndUpdate(
    {},
    { $set: req.body },
    { new: true, upsert: true }
  );

  res.status(200).json({
    success: true,
    message: "Homepage CMS updated live.",
    data: cms,
  });
}

// 6. Customers Directory & Cascade Deletion
export async function getAllCustomersAdmin(_req: Request, res: Response): Promise<void> {
  const customers = await User.find({ role: "customer" })
    .select("-passwordHash")
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({ success: true, data: customers });
}

async function cascadeDeleteCustomers(rawIds: string[]): Promise<{
  deletedUsers: number;
  deletedOrders: number;
  deletedChats: number;
  deletedReviews: number;
}> {
  const validIds = rawIds.filter((id) => mongoose.Types.ObjectId.isValid(String(id)));
  if (validIds.length === 0) {
    return { deletedUsers: 0, deletedOrders: 0, deletedChats: 0, deletedReviews: 0 };
  }

  const users = await User.find({ _id: { $in: validIds }, role: "customer" })
    .select("_id email")
    .lean();

  if (users.length === 0) {
    return { deletedUsers: 0, deletedOrders: 0, deletedChats: 0, deletedReviews: 0 };
  }

  const userObjectIds = users.map((u) => u._id);
  const userStringIds = users.map((u) => String(u._id));
  const sessionIds = userStringIds.map((id) => `cust_${id}`);
  const emails = users.map((u) => u.email).filter(Boolean);

  const [orderRes, chatRes, reviewRes, userRes] = await Promise.all([
    Order.deleteMany({
      $or: [
        { userId: { $in: userObjectIds } },
        ...(emails.length > 0 ? [{ "customerInformation.email": { $in: emails } }] : []),
      ],
    }),
    ChatMessage.deleteMany({
      $or: [
        { customerId: { $in: userStringIds } },
        { sessionId: { $in: sessionIds } },
      ],
    }),
    Review.deleteMany({ userId: { $in: userObjectIds } }),
    User.deleteMany({ _id: { $in: userObjectIds }, role: "customer" }),
  ]);

  return {
    deletedUsers: userRes.deletedCount || 0,
    deletedOrders: orderRes.deletedCount || 0,
    deletedChats: chatRes.deletedCount || 0,
    deletedReviews: reviewRes.deletedCount || 0,
  };
}

export async function deleteCustomerAdmin(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const stats = await cascadeDeleteCustomers([id]);
  if (stats.deletedUsers === 0) {
    res.status(404).json({ success: false, error: "Customer not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: `Customer and ${stats.deletedOrders} associated order(s) permanently deleted.`,
    data: stats,
  });
}

export async function bulkDeleteCustomersAdmin(req: Request, res: Response): Promise<void> {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ success: false, error: "Customer IDs array is required." });
    return;
  }

  const stats = await cascadeDeleteCustomers(ids);
  res.status(200).json({
    success: true,
    message: `${stats.deletedUsers} customer(s) and ${stats.deletedOrders} order(s) permanently deleted.`,
    data: stats,
  });
}

// 7. Coupons Management
export async function getAllCouponsAdmin(_req: Request, res: Response): Promise<void> {
  const coupons = await Coupon.find().sort({ createdAt: -1 }).lean();
  res.status(200).json({ success: true, data: coupons });
}

export async function createCouponAdmin(req: Request, res: Response): Promise<void> {
  const coupon = await Coupon.create(req.body);
  res.status(201).json({
    success: true,
    message: "Promotional coupon created.",
    data: coupon,
  });
}

export async function updateCouponAdmin(req: Request, res: Response): Promise<void> {
  const rawId = (req.params.id || "").trim();
  const isObjectId = mongoose.Types.ObjectId.isValid(rawId);

  const updated = await Coupon.findOneAndUpdate(
    {
      $or: [
        ...(isObjectId ? [{ _id: rawId }] : []),
        { code: rawId.toUpperCase() },
        { code: rawId },
      ],
    },
    req.body,
    { new: true }
  );

  if (!updated) {
    res.status(404).json({ success: false, error: "Coupon not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: `Coupon ${updated.code} updated.`,
    data: updated,
  });
}

export async function deleteCouponAdmin(req: Request, res: Response): Promise<void> {
  const rawId = (req.params.id || "").trim();
  const isObjectId = mongoose.Types.ObjectId.isValid(rawId);

  const deleted = await Coupon.findOneAndDelete({
    $or: [
      ...(isObjectId ? [{ _id: rawId }] : []),
      { code: rawId.toUpperCase() },
      { code: rawId },
    ],
  });

  if (!deleted) {
    res.status(404).json({ success: false, error: "Coupon not found" });
    return;
  }

  res.status(200).json({
    success: true,
    message: `Coupon ${deleted.code} deleted successfully.`,
    data: deleted,
  });
}

export async function getActivePublicCoupons(_req: Request, res: Response): Promise<void> {
  const now = new Date();
  const coupons = await Coupon.find({
    isActive: true,
    startDate: { $lte: now },
    expiryDate: { $gte: now },
  })
    .sort({ discountValue: -1 })
    .select("code discountType discountValue minOrderValue maxDiscount appliesTo productSlugs expiryDate")
    .lean();

  res.status(200).json({ success: true, data: coupons });
}

// 8. Store Settings
export async function updateStoreSettingsAdmin(req: Request, res: Response): Promise<void> {
  let settings = await StoreSetting.findOne();
  if (!settings) {
    settings = await StoreSetting.create(req.body);
  } else {
    Object.assign(settings, req.body);
    await settings.save();
  }

  res.status(200).json({
    success: true,
    message: "Store settings saved.",
    data: settings,
  });
}
