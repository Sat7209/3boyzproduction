import nodemailer from "nodemailer";
import { validateSmtpConfig } from "./config.js";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

export function buildNotificationMessage(delivery, fromAddress) {
  const eventDate = String(delivery.event_date).slice(0, 10);
  if (delivery.notification_type === "EMAIL_ADMIN") {
    const fields = [
      ["Name", delivery.name],
      ["Phone", delivery.phone],
      ["Email", delivery.email || "Not provided"],
      ["Event", delivery.event_type],
      ["Date", eventDate],
      ["Location", delivery.event_location],
      ["Message", delivery.message]
    ];
    const text = [
      "New website enquiry",
      ...fields.map(([label, value]) => `${label}: ${value}`)
    ].join("\n");
    const html = `
      <h1>New website enquiry</h1>
      <table role="presentation" cellspacing="0" cellpadding="6">
        ${fields.map(([label, value]) => `
          <tr>
            <th align="left" valign="top">${escapeHtml(label)}</th>
            <td>${escapeHtml(value).replace(/\n/g, "<br>")}</td>
          </tr>
        `).join("")}
      </table>
    `;
    return {
      from: fromAddress,
      to: delivery.recipient_email,
      replyTo: delivery.email || undefined,
      subject: `Lead from website - ${delivery.phone}`,
      text,
      html
    };
  }

  if (delivery.notification_type === "EMAIL_CUSTOMER") {
    const name = delivery.name;
    const eventType = delivery.event_type;
    const location = delivery.event_location;
    const text = [
      `Hello ${name},`,
      "",
      "Thank you for getting in touch with 3Boyz Production. We’ve received your enquiry.",
      `Event: ${eventType}`,
      `Date: ${eventDate}`,
      `Location: ${location}`,
      "",
      "Someone from our team will contact you soon to discuss the details.",
      "",
      "3Boyz Production"
    ].join("\n");
    const html = `
      <p>Hello ${escapeHtml(name)},</p>
      <p>Thank you for getting in touch with 3Boyz Production. We’ve received your enquiry.</p>
      <ul>
        <li><strong>Event:</strong> ${escapeHtml(eventType)}</li>
        <li><strong>Date:</strong> ${escapeHtml(eventDate)}</li>
        <li><strong>Location:</strong> ${escapeHtml(location)}</li>
      </ul>
      <p>Someone from our team will contact you soon to discuss the details.</p>
      <p>3Boyz Production</p>
    `;
    return {
      from: fromAddress,
      to: delivery.recipient_email,
      subject: "We received your enquiry – 3Boyz Production",
      text,
      html
    };
  }

  const error = new Error("Unsupported notification event.");
  error.code = "UNSUPPORTED_NOTIFICATION_EVENT";
  throw error;
}

export function createZohoTransport(smtp, transportFactory = nodemailer.createTransport) {
  validateSmtpConfig(smtp);
  return transportFactory({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    requireTLS: !smtp.secure,
    auth: { user: smtp.user, pass: smtp.password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
    tls: { minVersion: "TLSv1.2" }
  });
}

export function createZohoMailer(smtp, transportFactory = nodemailer.createTransport) {
  let transport;
  return async (delivery) => {
    if (delivery.notification_type === "EMAIL_ADMIN" && !delivery.recipient_email) {
      const error = new Error("Admin notification recipients are not configured.");
      error.code = "ADMIN_RECIPIENT_NOT_CONFIGURED";
      throw error;
    }

    if (!transport) transport = createZohoTransport(smtp, transportFactory);
    const message = buildNotificationMessage(delivery, smtp.from);
    const result = await transport.sendMail({
      ...message,
      disableFileAccess: true,
      disableUrlAccess: true
    });
    if (!result.accepted?.length) {
      const error = new Error("The SMTP provider did not accept the recipient.");
      error.code = "SMTP_RECIPIENT_REJECTED";
      throw error;
    }
    return { messageId: result.messageId };
  };
}
