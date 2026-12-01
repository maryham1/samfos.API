import { Resend } from "resend";

// ============================================================
// RESEND CONFIGURATION
// ============================================================

const resend = new Resend(process.env.RESEND_API_KEY);

function getSender() {
  const email = process.env.RESEND_FROM_EMAIL;

  if (!email) {
    throw new Error("RESEND_FROM_EMAIL is not configured.");
  }

  return `Samfos Engineering <${email}>`;
}

// ============================================================
// SHARED EMAIL HELPERS
// ============================================================

/**
 * Escape dynamic values before inserting them into HTML.
 * This prevents user-submitted content from injecting HTML.
 */
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

/**
 * Send an email through Resend.
 */
async function sendEmail(emailData) {
  if (!process.env.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured.");
  }

  const { data, error } = await resend.emails.send({
    ...emailData,
    from: emailData.from || getSender(),
  });

  if (error) {
    console.error("Resend email error:", error);
    throw new Error(error.message || "Failed to send email.");
  }

  return data;
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 2,
  }).format(Number(amount));
}

/**
 * Generate the private order tracking URL.
 * The URL is sent only to the buyer through email.
 */
function getOrderTrackingUrl(order) {
  const frontendUrl = process.env.FRONTEND_URL;

  if (!frontendUrl) {
    throw new Error("FRONTEND_URL is not configured.");
  }

  if (!order.trackingToken) {
    throw new Error("Order tracking token is missing.");
  }

  return new URL(
    `/track-order/${encodeURIComponent(order.trackingToken)}`,
    frontendUrl,
  ).toString();
}

function getEmailWrapper(content) {
  return `
    <div style="
      font-family: Arial, Helvetica, sans-serif;
      background: #f5f7fa;
      padding: 30px 15px;
      color: #333333;
    ">
      <div style="
        max-width: 650px;
        margin: auto;
        background: #ffffff;
        border-radius: 8px;
        overflow: hidden;
      ">

        <div style="
          background: #082B78;
          padding: 25px;
          text-align: center;
        ">
          <h2 style="
            color: #ffffff;
            margin: 0;
          ">
            Samfos Engineering
          </h2>
        </div>

        <div style="padding: 30px;">
          ${content}
        </div>

        <div style="
          padding: 20px;
          background: #f5f7fa;
          text-align: center;
          font-size: 12px;
          color: #777777;
        ">
          <p style="margin: 0;">
            © ${new Date().getFullYear()} Samfos Engineering
          </p>

          <p style="margin: 8px 0 0;">
            This is an automated transactional email.
          </p>
        </div>

      </div>
    </div>
  `;
}

// ============================================================
// CONTACT FORM EMAIL
// ============================================================

export async function sendContactEmail({
  fullName,
  email,
  phone,
  subject,
  message,
}) {
  const safeName = escapeHtml(fullName);
  const safeEmail = escapeHtml(email);
  const safePhone = escapeHtml(phone);
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message);

  const emailData = {
    to: process.env.CONTACT_EMAIL,
    from: getSender(),
    replyTo: email,
    subject: `New Contact Message: ${subject}`,

    text: `
New contact message from the Samfos Engineering website.

Name: ${fullName}
Email: ${email}
Phone: ${phone}
Subject: ${subject}

Message:
${message}
    `,

    html: `
      <div style="font-family: Arial, sans-serif; max-width: 650px; margin: auto; color: #333;">

        <div style="background: #082B78; padding: 24px;">
          <h2 style="color: white; margin: 0;">
            New Contact Message
          </h2>
        </div>

        <div style="padding: 24px; border: 1px solid #eee;">

          <p>
            A new message has been submitted through the
            <strong>Samfos Engineering</strong> website.
          </p>

          <hr />

          <p>
            <strong>Name:</strong><br />
            ${safeName}
          </p>

          <p>
            <strong>Email:</strong><br />
            ${safeEmail}
          </p>

          <p>
            <strong>Phone:</strong><br />
            ${safePhone}
          </p>

          <p>
            <strong>Subject:</strong><br />
            ${safeSubject}
          </p>

          <div style="margin-top: 24px;">
            <strong>Message:</strong>

            <div style="
              margin-top: 10px;
              padding: 16px;
              background: #f5f7fa;
              border-left: 4px solid #00A9E0;
              white-space: pre-wrap;
            ">
              ${safeMessage}
            </div>
          </div>

        </div>

        <p style="font-size: 12px; color: #777; margin-top: 20px;">
          This email was automatically generated from the Samfos Engineering
          contact form.
        </p>

      </div>
    `,
  };

  return sendEmail(emailData);
}

// ============================================================
// ORDER CREATED EMAIL
// ============================================================

export async function sendOrderCreatedEmail(order) {
  const itemsHtml = order.items
    .map(
      (item) => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #eeeeee;">
            ${escapeHtml(item.product.name)}
          </td>

          <td style="
            padding: 10px;
            border-bottom: 1px solid #eeeeee;
            text-align: center;
          ">
            ${escapeHtml(item.quantity)}
          </td>

          <td style="
            padding: 10px;
            border-bottom: 1px solid #eeeeee;
            text-align: right;
          ">
            ${formatCurrency(item.unitPrice)}
          </td>

          <td style="
            padding: 10px;
            border-bottom: 1px solid #eeeeee;
            text-align: right;
          ">
            ${formatCurrency(item.subtotal)}
          </td>
        </tr>
      `,
    )
    .join("");

  const html = getEmailWrapper(`
    <h2 style="color: #082B78;">
      Order Received
    </h2>

    <p>
      Hello ${escapeHtml(order.customerName)},
    </p>

    <p>
      Thank you for shopping with Samfos Engineering.
      We have received your order.
    </p>

    <div style="
      background: #f5f7fa;
      padding: 16px;
      margin: 20px 0;
      border-left: 4px solid #00A9E0;
    ">
      <strong>Order Number:</strong>
      ${escapeHtml(order.orderNumber)}
    </div>

    <h3>Order Summary</h3>

    <table style="
      width: 100%;
      border-collapse: collapse;
    ">
      <thead>
        <tr style="background: #f5f7fa;">
          <th style="padding: 10px; text-align: left;">
            Product
          </th>

          <th style="padding: 10px;">
            Qty
          </th>

          <th style="padding: 10px; text-align: right;">
            Price
          </th>

          <th style="padding: 10px; text-align: right;">
            Total
          </th>
        </tr>
      </thead>

      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div style="
      margin-top: 20px;
      text-align: right;
      line-height: 1.8;
    ">
      <div>
        Subtotal:
        <strong>${formatCurrency(order.subtotal)}</strong>
      </div>

      <div>
        Delivery:
        <strong>${formatCurrency(order.deliveryFee)}</strong>
      </div>

      <div style="
        font-size: 18px;
        color: #082B78;
      ">
        Total:
        <strong>${formatCurrency(order.totalAmount)}</strong>
      </div>
    </div>

    <h3>Delivery Address</h3>

    <p>
      ${escapeHtml(order.deliveryAddress)}<br />
      ${escapeHtml(order.city)}, ${escapeHtml(order.state)}
    </p>

    <p>
      Your order is currently awaiting payment confirmation.
    </p>

    <p>
      Please keep your order number safe because you will use it
      when tracking your order.
    </p>
  `);

  return sendEmail({
    to: order.customerEmail,
    subject: `Order Received - ${order.orderNumber}`,
    html,
    text: `
Hello ${order.customerName},

We have received your Samfos Engineering order.

Order Number: ${order.orderNumber}
Total: ${formatCurrency(order.totalAmount)}
Payment Status: Pending

Thank you for shopping with Samfos Engineering.
    `,
  });
}

// ============================================================
// PAYMENT SUCCESSFUL EMAIL
// ============================================================

export async function sendPaymentSuccessfulEmail(order) {
  // Generate the buyer's private tracking link.
  const trackingUrl = getOrderTrackingUrl(order);
  const safeTrackingUrl = escapeHtml(trackingUrl);

  const html = getEmailWrapper(`
    <h2 style="color: #082B78;">
      Payment Successful
    </h2>

    <p>
      Hello ${escapeHtml(order.customerName)},
    </p>

    <p>
      Your payment has been successfully received and your
      order has been confirmed.
    </p>

    <div style="
      background: #f0f9f4;
      padding: 18px;
      border-left: 4px solid #16a34a;
      margin: 20px 0;
    ">
      <strong>Payment Successful</strong>
    </div>

    <p>
      <strong>Order Number:</strong>
      ${escapeHtml(order.orderNumber)}
    </p>

    <p>
      <strong>Amount Paid:</strong>
      ${formatCurrency(order.totalAmount)}
    </p>

    <p>
      <strong>Order Status:</strong>
      Paid
    </p>

    <p>
      Your order will now be prepared for processing and delivery.
    </p>

    <div style="
      text-align: center;
      margin: 30px 0;
    ">
      <a
        href="${safeTrackingUrl}"
        style="
          display: inline-block;
          background: #082B78;
          color: #ffffff;
          padding: 15px 30px;
          border-radius: 6px;
          text-decoration: none;
          font-weight: bold;
          font-size: 15px;
        "
      >
        Track Your Order
      </a>
    </div>

    <p style="
      font-size: 13px;
      color: #666666;
      text-align: center;
    ">
      Click the button above to view your order status and delivery progress.
    </p>

    <p>
      If the button does not work, copy and paste this link into your browser:
    </p>

    <p style="
      word-break: break-all;
      font-size: 13px;
    ">
      <a href="${safeTrackingUrl}" style="color: #082B78;">
        ${safeTrackingUrl}
      </a>
    </p>

    <p style="margin-top: 30px;">
      Thank you for choosing
      <strong>Samfos Engineering.</strong>
    </p>
  `);

  return sendEmail({
    to: order.customerEmail,
    subject: `Payment Confirmed - ${order.orderNumber}`,
    html,
    text: `
Hello ${order.customerName},

Your payment has been successfully received.

Order Number: ${order.orderNumber}
Amount Paid: ${formatCurrency(order.totalAmount)}
Order Status: Paid

Your order will now be processed.

Track your order using the link below:
${trackingUrl}

Thank you for choosing Samfos Engineering.
    `,
  });
}

// ============================================================
// ORDER STATUS EMAIL
// ============================================================

const ORDER_STATUS_MESSAGES = {
  PROCESSING: {
    title: "Your Order Is Being Processed",
    message: "Your order is currently being prepared by our team.",
  },

  READY_FOR_DELIVERY: {
    title: "Your Order Is Ready for Delivery",
    message: "Your order has been prepared and is ready for delivery.",
  },

  SHIPPED: {
    title: "Your Order Has Been Shipped",
    message: "Your order has left our facility and is on its way.",
  },

  OUT_FOR_DELIVERY: {
    title: "Your Order Is Out for Delivery",
    message: "Your order is currently out for delivery.",
  },

  DELIVERED: {
    title: "Your Order Has Been Delivered",
    message:
      "Your order has been marked as delivered. Thank you for choosing Samfos Engineering.",
  },

  CANCELLED: {
    title: "Order Cancelled",
    message:
      "Your order has been cancelled. Please contact Samfos Engineering if you have any questions.",
  },
};

export async function sendOrderStatusEmail(order, status) {
  const statusInfo = ORDER_STATUS_MESSAGES[status];

  if (!statusInfo) {
    return;
  }

  const html = getEmailWrapper(`
    <h2 style="color: #082B78;">
      ${escapeHtml(statusInfo.title)}
    </h2>

    <p>
      Hello ${escapeHtml(order.customerName)},
    </p>

    <p>
      ${escapeHtml(statusInfo.message)}
    </p>

    <div style="
      background: #f5f7fa;
      padding: 18px;
      border-left: 4px solid #00A9E0;
      margin: 20px 0;
    ">
      <p style="margin: 0 0 8px;">
        <strong>Order Number:</strong>
        ${escapeHtml(order.orderNumber)}
      </p>

      <p style="margin: 0;">
        <strong>Current Status:</strong>
        ${escapeHtml(status.replaceAll("_", " "))}
      </p>
    </div>

    <p>
      Thank you for choosing Samfos Engineering.
    </p>
  `);

  return sendEmail({
    to: order.customerEmail,
    subject: `${statusInfo.title} - ${order.orderNumber}`,
    html,
    text: `
Hello ${order.customerName},

${statusInfo.message}

Order Number: ${order.orderNumber}
Current Status: ${status.replaceAll("_", " ")}

Thank you for choosing Samfos Engineering.
    `,
  });
}

// ============================================================
// REFUND COMPLETED EMAIL
// ============================================================

export async function sendRefundCompletedEmail(order, payment) {
  const html = getEmailWrapper(`
    <h2 style="color: #082B78;">
      Refund Completed
    </h2>

    <p>
      Hello ${escapeHtml(order.customerName)},
    </p>

    <p>
      Your refund for order
      <strong>${escapeHtml(order.orderNumber)}</strong>
      has been processed.
    </p>

    <div style="
      background: #f5f7fa;
      padding: 18px;
      border-left: 4px solid #00A9E0;
      margin: 20px 0;
    ">
      <p>
        <strong>Order Number:</strong>
        ${escapeHtml(order.orderNumber)}
      </p>

      <p>
        <strong>Refund Amount:</strong>
        ${formatCurrency(payment.amount)}
      </p>

      <p>
        <strong>Status:</strong>
        Refunded
      </p>
    </div>

    <p>
      Depending on your bank or payment method, it may take some
      time before the refunded amount appears in your account.
    </p>

    <p>
      If you have any questions, please contact Samfos Engineering.
    </p>
  `);

  return sendEmail({
    to: order.customerEmail,
    subject: `Refund Completed - ${order.orderNumber}`,
    html,
    text: `
Hello ${order.customerName},

Your refund has been processed.

Order Number: ${order.orderNumber}
Refund Amount: ${formatCurrency(payment.amount)}
Status: Refunded

Thank you.
Samfos Engineering
    `,
  });
}

// ============================================================
// ADMIN PASSWORD RESET EMAIL
// ============================================================

export async function sendPasswordResetEmail({ email, name, resetUrl }) {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(resetUrl);

  const html = getEmailWrapper(`
    <h2 style="color: #082B78;">
      Reset Your Password
    </h2>

    <p>Hello ${safeName},</p>

    <p>
      We received a request to reset the password associated
      with your Samfos Engineering admin account.
    </p>

    <p>
      Click the button below to create a new password.
    </p>

    <div style="text-align: center; margin: 30px 0;">
      <a
        href="${safeUrl}"
        style="
          display: inline-block;
          background: #2563EB;
          color: #ffffff;
          padding: 14px 28px;
          border-radius: 6px;
          text-decoration: none;
          font-weight: bold;
        "
      >
        Reset Password
      </a>
    </div>

    <p>
      This link will expire in 15 minutes and can only be used once.
    </p>

    <p>
      If you did not request a password reset, you can safely
      ignore this email.
    </p>
  `);

  return sendEmail({
    to: email,
    subject: "Reset Your Samfos Engineering Admin Password",
    html,
    text: `
Hello ${name},

We received a request to reset your Samfos Engineering admin password.

Use the link below to create a new password:

${resetUrl}

This link expires in 15 minutes and can only be used once.

If you did not request this, please ignore this email.

Samfos Engineering
    `,
  });
}
