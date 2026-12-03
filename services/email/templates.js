'use strict';

const esc = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

function layout(title, body) {
  return `<!doctype html><html><body style="margin:0;background:#f4f6fb;padding:24px;font-family:Arial,sans-serif;color:#0b1b33">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:auto;background:#ffffff;border-radius:12px">
    <tr><td style="padding:24px 28px;border-bottom:3px solid #b8860b">
      <p style="margin:0;font-size:13px;letter-spacing:3px;color:#b8860b;font-weight:bold">POWEROS</p>
      <h1 style="margin:8px 0 0;font-size:22px">${esc(title)}</h1>
    </td></tr>
    <tr><td style="padding:24px 28px;font-size:15px;line-height:1.6">${body}</td></tr>
    <tr><td style="padding:16px 28px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px">
      This is an automated message from PowerOS. Do not reply directly.
    </td></tr>
  </table>
</body></html>`;
}

function action(text, url) {
  return `<p><a href="${esc(url)}" style="display:inline-block;padding:10px 18px;background:#0b1b33;color:#ffffff;border-radius:8px;text-decoration:none">${esc(text)}</a></p>`;
}

const builders = {
  signup_verification: (c) => ({
    text: `Welcome to PowerOS${c.businessName ? ` (${c.businessName})` : ''}.\n\nVerify your email: ${c.verificationLink || ''}\n\nIf you did not create this account, ignore this message.\n\n— PowerOS`,
    html: layout('Verify your PowerOS account', `<p>Welcome${c.businessName ? ` to <strong>${esc(c.businessName)}</strong>` : ''}.</p><p>Confirm your email address to finish setting up your account.</p>${action('Verify email', c.verificationLink || '#')}<p style="color:#64748b;font-size:12px">If the button does not work, copy this link into your browser:<br>${esc(c.verificationLink || '')}</p>`),
  }),

  lead_notification: (c) => ({
    text: `New PowerOS ${c.plan_code === 'demo' ? 'demo request' : 'lead'}.\n\nName: ${c.full_name || ''}\nBusiness: ${c.business_name || ''}\nEmail: ${c.email || ''}\nPhone: ${c.phone || '-'}\nBranches: ${c.branches ?? '-'}\nPlan: ${c.plan_code || '-'}\n\n${c.message || ''}\n\nLead ${c.leadId || ''}`,
    html: layout(`New ${c.plan_code === 'demo' ? 'demo request' : 'lead'}: ${c.business_name || ''}`, `<p><strong>${esc(c.full_name || '')}</strong> from <strong>${esc(c.business_name || '')}</strong> wants to talk to sales.</p><p>Email: ${esc(c.email || '')}<br>Phone: ${esc(c.phone || '-')}<br>Branches: ${esc(c.branches ?? '-')}<br>Plan: ${esc(c.plan_code || '-')}</p><blockquote style="margin:0;padding:12px 16px;background:#f8fafc;border-left:3px solid #b8860b">${esc(c.message || '')}</blockquote>${action('Open lead in platform', `${c.platformUrl || 'http://localhost:3001'}/platform/leads`)}`),
  }),

  lead_confirmation: (c) => ({
    text: `Hello ${c.fullName || ''},\n\nThanks for contacting PowerOS about ${c.businessName || 'your business'}. We have your request and a specialist will reply to ${c.email || 'your email'} ${c.responseWindow ? `within ${c.responseWindow}` : 'shortly'}.\n\nIf you asked for a demo, we will confirm a time by email.\n\n— PowerOS`,
    html: layout('We have your request', `<p>Hello ${esc(c.fullName || '')},</p><p>Thanks for contacting PowerOS about <strong>${esc(c.businessName || 'your business')}</strong>. A specialist will reply to ${esc(c.email || 'your email')} ${c.responseWindow ? `within <strong>${esc(c.responseWindow)}</strong>` : 'shortly'}.</p>${c.demo ? '<p>If you requested a demo, we will confirm a time by email.</p>' : ''}`),
  }),

  support_new: (c) => ({
    text: `New support ticket ${c.ticket_no || c.ticketId || ''}.\nCompany: ${c.company || ''}\nSubject: ${c.subject || ''}\nPriority: ${c.priority || ''}\n\n${c.body || ''}\n\nTicket ${c.ticketId || ''}`,
    html: layout('New support ticket', `<p><strong>${esc(c.company || 'A customer')}</strong> opened a ticket.</p><p>Subject: <strong>${esc(c.subject || '')}</strong><br>Priority: ${esc(c.priority || '')}</p><blockquote style="margin:0;padding:12px 16px;background:#f8fafc;border-left:3px solid #b8860b">${esc(c.body || '')}</blockquote>${action('Open ticket in platform', `${c.platformUrl || 'http://localhost:3001'}/platform/support`)}`),
  }),

  support_ack: (c) => ({
    text: `Hello ${c.fullName || ''},\n\nWe have your support request “${c.subject || ''}” (ticket ${c.ticket_no || c.ticketId || ''}). Our team will respond within ${c.responseWindow || 'one business day'}.\n\n— PowerOS support`,
    html: layout('Support request received', `<p>Hello ${esc(c.fullName || '')},</p><p>We have your request <strong>${esc(c.subject || '')}</strong> (ticket ${esc(c.ticket_no || c.ticketId || '')}). Our team will respond within <strong>${esc(c.responseWindow || 'one business day')}</strong>.</p>`),
  }),

  support_reply_internal: (c) => ({
    text: `New reply on support ticket ${c.ticket_no || c.ticketId || ''} from ${c.authorName || 'the customer'}.\n\n${c.body || ''}\n\nTicket ${c.ticketId || ''}`,
    html: layout('New support reply', `<p><strong>${esc(c.authorName || 'The customer')}</strong> replied to ticket ${esc(c.ticket_no || c.ticketId || '')}.</p><blockquote style="margin:0;padding:12px 16px;background:#f8fafc;border-left:3px solid #b8860b">${esc(c.body || '')}</blockquote>${action('Open ticket in platform', `${c.platformUrl || 'http://localhost:3001'}/platform/support`)}`),
  }),

  payment_receipt_internal: (c) => ({
    text: `Payment received for invoice ${c.invoice_no || c.invoice_id || ''}.\nPayment: ${c.payment_id || ''}\nAmount: ${c.amount_minor ?? ''} paise\nOrganisation: ${c.org_id || ''}\n\n— PowerOS billing`,
    html: layout('Payment received', `<p>A Razorpay payment was captured for invoice <strong>${esc(c.invoice_no || c.invoice_id || '')}</strong>.</p><p>Payment id: ${esc(c.payment_id || '')}<br>Amount: ${esc(c.amount_minor ?? '')} paise<br>Organisation: ${esc(c.org_id || '')}</p>`),
  }),

  trial_ending: (c) => ({
    text: `Hello ${c.organisation || 'there'},\n\nYour PowerOS free trial ends in ${c.daysLeft ?? 0} day${Number(c.daysLeft) === 1 ? '' : 's'}. Choose a plan to keep full access.\n\n${c.dashboardUrl || ''}\n\n— PowerOS`,
    html: layout('Your trial is ending', `<p>Hello ${esc(c.organisation || 'there')},</p><p>Your PowerOS free trial ends in <strong>${esc(c.daysLeft ?? 0)} day${Number(c.daysLeft) === 1 ? '' : 's'}</strong>. Choose a plan before then to keep full access.</p>${action('Choose a plan', c.dashboardUrl || '#')}`),
  }),

  trial_expired: (c) => ({
    text: `Hello ${c.organisation || 'there'},\n\nYour PowerOS trial has ended and the account is now read-only until you choose a plan.\n\n${c.dashboardUrl || ''}\n\n— PowerOS`,
    html: layout('Your trial has ended', `<p>Hello ${esc(c.organisation || 'there')},</p><p>Your trial has ended. Billing and exports still work, but everyday ERP writes are paused until a plan is active.</p>${action('Choose a plan', c.dashboardUrl || '#')}`),
  }),

  'dunning-reminder': (c) => ({
    text: `Hello ${c.company || 'there'},\n\nYour PowerOS subscription needs attention (status: ${c.status || ''}).\nReview and update your payment method here: ${c.billing_url || ''}\n\nIf you have already paid, ignore this reminder.\n\n— PowerOS`,
    html: layout('Payment action required', `<p>Hello ${esc(c.company || 'there')},</p><p>Your PowerOS subscription needs attention. Current status: <strong>${esc(c.status || '')}</strong>.</p>${action('Review billing', c.billing_url || '#')}<p style="color:#64748b;font-size:12px">If you have already paid, you can ignore this reminder.</p>`),
  }),

  platform_invitation: (c) => ({
    text: `You have been invited to join the PowerOS platform console as ${c.role || 'a team member'}.\nInvited by: ${c.invitedBy || 'a platform administrator'}\n\nAccept your invitation: ${c.inviteUrl || ''}\n\n— PowerOS`,
    html: layout('Platform invitation', `<p>You have been invited to join the PowerOS platform console as <strong>${esc(c.role || 'a team member')}</strong>.</p><p>Invited by ${esc(c.invitedBy || 'a platform administrator')}.</p>${action('Accept invitation', c.inviteUrl || '#')}`),
  }),

  staff_invitation: (c) => ({
    text: `Hello ${c.fullName || ''},\n\n${c.invitedBy || 'Your administrator'} invited you to join ${c.company || 'your company'} on PowerOS as ${c.role || 'a team member'}.\n\nCreate your account here: ${c.signupUrl || ''}\nThis invitation expires ${c.expiresAt || 'in 14 days'}.\n\n— PowerOS`,
    html: layout('You are invited to PowerOS', `<p>Hello ${esc(c.fullName || '')},</p><p><strong>${esc(c.invitedBy || 'Your administrator')}</strong> invited you to join <strong>${esc(c.company || 'your company')}</strong> on PowerOS as <strong>${esc(c.role || 'a team member')}</strong>.</p>${action('Create your account', c.signupUrl || '#')}<p style="color:#64748b;font-size:12px">This invitation expires ${esc(c.expiresAt || 'in 14 days')}.</p>`),
  }),

  password_reset: (c) => ({
    text: `Hello ${c.fullName || ''},\n\nWe received a request to reset your PowerOS password. Use this link within ${c.expiresIn || '30 minutes'}: ${c.resetLink || ''}\n\nIf you did not request this, you can ignore this email.\n\n— PowerOS`,
    html: layout('Reset your password', `<p>Hello ${esc(c.fullName || '')},</p><p>We received a request to reset your PowerOS password.</p>${action('Choose a new password', c.resetLink || '#')}<p style="color:#64748b;font-size:12px">The link expires ${esc(c.expiresIn || 'in 30 minutes')}. If you did not request it, you can ignore this email.</p>`),
  }),

  email_change_current: (c) => ({
    text: `Hello ${c.fullName || ''},\n\nYou asked to change your PowerOS email address from ${c.currentEmail || ''} to ${c.newEmail || ''}. Confirm within ${c.expiresIn || '30 minutes'}: ${c.confirmLink || ''}\n\nIf you did not request this, ignore this email.\n\n— PowerOS`,
    html: layout('Confirm your email change', `<p>Hello ${esc(c.fullName || '')},</p><p>You asked to change your PowerOS email address from <strong>${esc(c.currentEmail || '')}</strong> to <strong>${esc(c.newEmail || '')}</strong>.</p>${action('Confirm this change', c.confirmLink || '#')}<p style="color:#64748b;font-size:12px">The link expires ${esc(c.expiresIn || 'in 30 minutes')}. If you did not request it, you can ignore this email.</p>`),
  }),

  email_change_new: (c) => ({
    text: `Hello ${c.fullName || ''},\n\nConfirm ${c.newEmail || ''} as your new PowerOS email address within ${c.expiresIn || '30 minutes'}: ${c.confirmLink || ''}\n\nIf you did not request this, ignore this email.\n\n— PowerOS`,
    html: layout('Confirm your new email address', `<p>Hello ${esc(c.fullName || '')},</p><p>Confirm <strong>${esc(c.newEmail || '')}</strong> as your new PowerOS email address.</p>${action('Confirm email address', c.confirmLink || '#')}<p style="color:#64748b;font-size:12px">The link expires ${esc(c.expiresIn || 'in 30 minutes')}. If you did not request it, you can ignore this email.</p>`),
  }),

  usage_summary: (c) => {
    const rows = Array.isArray(c.rows) ? c.rows : [];
    const limitText = (limit) => (limit === null || limit === undefined ? 'Unlimited' : String(limit));
    const lines = rows
      .map((row) => `${row.label || ''}: ${row.used ?? 0} / ${limitText(row.limit)}`)
      .join('\n');
    const htmlRows = rows
      .map((row) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e2e8f0">${esc(row.label || '')}</td><td style="padding:8px 0;border-bottom:1px solid #e2e8f0">${esc(row.used ?? 0)}</td><td style="padding:8px 0;border-bottom:1px solid #e2e8f0">${esc(limitText(row.limit))}</td></tr>`)
      .join('');
    return {
      text: `Hello ${c.organisation || 'there'},\n\nHere is your PowerOS usage for ${c.periodLabel || 'this month'}:\n${lines}\n\nReview your plan: ${c.billingUrl || ''}\n\n— PowerOS`,
      html: layout(`Usage summary — ${c.periodLabel || 'this month'}`, `<p>Hello ${esc(c.organisation || 'there')},</p><p>Here is your PowerOS usage for <strong>${esc(c.periodLabel || 'this month')}</strong>.</p><table width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;font-size:14px"><thead><tr><th align="left" style="padding:8px 0;color:#64748b">Metric</th><th align="left" style="padding:8px 0;color:#64748b">Used</th><th align="left" style="padding:8px 0;color:#64748b">Plan limit</th></tr></thead><tbody>${htmlRows}</tbody></table>${action('Review your plan', c.billingUrl || '#')}${c.dashboardUrl ? `<p style="color:#64748b;font-size:12px">You can also open your <a href="${esc(c.dashboardUrl)}">dashboard</a>.</p>` : ''}`),
    };
  },

  support_csat: (c) => ({
    text: `Hello,\n\nYour PowerOS support ticket “${c.subject || ''}” has been resolved.\n\nTell us how we did: ${c.supportUrl || ''}\n\n— PowerOS support`,
    html: layout('How did we do?', `<p>Hello,</p><p>Your PowerOS support ticket <strong>${esc(c.subject || '')}</strong> has been resolved.</p>${action('Share feedback', c.supportUrl || '#')}<p style="color:#64748b;font-size:12px">The survey takes less than a minute.</p>`),
  }),

  payment_failed: (c) => ({
    text: `Hello ${c.company || 'there'},\n\nWe could not collect the payment for invoice ${c.invoice_no || c.invoice_id || ''} (${c.amount_minor ?? ''} paise).\n\nUpdate your payment details here: ${c.billingUrl || ''}\n\n— PowerOS billing`,
    html: layout('Payment could not be collected', `<p>Hello ${esc(c.company || 'there')},</p><p>We could not collect the payment for invoice <strong>${esc(c.invoice_no || c.invoice_id || '')}</strong>.</p><p>Amount: ${esc(String(c.amount_minor ?? ''))} paise</p>${action('Review billing', c.billingUrl || '#')}`),
  }),

  smoke_test: (c) => ({
    text: `PowerOS email outbox smoke test. ${c.message || ''}`,
    html: layout('Outbox smoke test', `<p>${esc(c.message || 'Durable outbox delivery check.')}</p>`),
  }),
};

/** Render a known template, falling back to caller-provided body text. */
function render(template, context, fallbackText, fallbackHtml) {
  const builder = builders[template];
  if (!builder) {
    const body = fallbackText || (template ? `template:${template}` : '');
    return {
      text: body,
      html: fallbackHtml || layout(template || 'Notification', `<p>${esc(body).replaceAll('\n', '<br>')}</p>`),
    };
  }
  const rendered = builder(context || {});
  return {
    text: rendered.text || fallbackText || '',
    html: rendered.html || fallbackHtml || layout(template, `<p>${esc(rendered.text).replaceAll('\n', '<br>')}</p>`),
  };
}

module.exports = { render, templates: Object.keys(builders) };
