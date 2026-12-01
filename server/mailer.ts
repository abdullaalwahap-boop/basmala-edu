import nodemailer from 'nodemailer';

export interface MailDeliveryResult {
  sent: boolean;
  provider: 'resend' | 'smtp' | 'none';
  error?: string;
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  if (!host || !user || !pass) return null;
  return { host, port, secure, user, pass };
}

export function getFromAddress(): string {
  const configured = process.env.EMAIL_FROM?.trim();
  if (configured) return configured;
  const smtpUser = process.env.SMTP_USER?.trim();
  if (smtpUser && smtpUser.includes('@')) {
    return `Smart Edu <${smtpUser}>`;
  }
  return 'Smart Edu <no-reply@smartedu.app>';
}

export function getMailerStatus(): {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  fromAddress: string;
} {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    return { configured: true, provider: 'resend', fromAddress: getFromAddress() };
  }
  const smtp = getSmtpConfig();
  if (smtp) {
    return { configured: true, provider: 'smtp', fromAddress: getFromAddress() };
  }
  return { configured: false, provider: 'none', fromAddress: getFromAddress() };
}

export function isMailerConfigured(): boolean {
  return getMailerStatus().configured;
}

async function sendEmailRaw(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<MailDeliveryResult> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const from = getFromAddress();

  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [opts.to],
          subject: opts.subject,
          html: opts.html,
          text: opts.text,
        }),
      });
      if (res.ok) {
        return { sent: true, provider: 'resend' };
      }
      const errBody = await res.text().catch(() => '');
      return { sent: false, provider: 'resend', error: `Resend HTTP ${res.status}: ${errBody.slice(0, 180)}` };
    } catch (err) {
      return {
        sent: false,
        provider: 'resend',
        error: err instanceof Error ? err.message : 'Resend request failed',
      };
    }
  }

  const smtp = getSmtpConfig();
  if (smtp) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
      });
      await transporter.sendMail({
        from,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      });
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      return {
        sent: false,
        provider: 'smtp',
        error: err instanceof Error ? err.message : 'SMTP delivery failed',
      };
    }
  }

  return { sent: false, provider: 'none', error: 'No email provider configured' };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendPasswordResetEmail(opts: {
  to: string;
  fullName: string;
  code: string;
  lang?: 'ar' | 'en';
}): Promise<MailDeliveryResult> {
  const safeName = escapeHtml(opts.fullName || 'Student');
  const safeCode = escapeHtml(opts.code);
  const subject =
    opts.lang === 'ar'
      ? 'Smart Edu — رمز استعادة كلمة المرور'
      : 'Smart Edu — Password Reset Verification Code';

  const html = `
    <div style="font-family: 'Cairo', 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #0D0A28; color: #F8FAFC; padding: 28px; border-radius: 16px; border: 1px solid #3B2F80;">
      <div style="font-size: 20px; font-weight: 800; color: #C4B5FD; margin-bottom: 12px;">Smart Edu</div>
      <h2 style="margin: 0 0 10px; font-size: 18px; color: #FFFFFF;">استعادة كلمة المرور · Password Reset</h2>
      <p style="margin: 0 0 14px; font-size: 14px; color: #CBD5E1; line-height: 1.6;">
        مرحباً ${safeName}،<br/>
        تم طلب إعادة تعيين كلمة المرور الخاصة بحسابك في Smart Edu. استخدم رمز التحقق التالي (صالح لمدة 30 دقيقة):
      </p>
      <div style="margin: 18px 0; padding: 14px 20px; background: #1D1752; border: 1px solid #7C3AED; border-radius: 12px; text-align: center; font-size: 26px; font-weight: 800; letter-spacing: 5px; color: #FDE047; font-family: monospace;">
        ${safeCode}
      </div>
      <p style="margin: 0; font-size: 12px; color: #94A3B8; line-height: 1.5;">
        إذا لم تطلب تغيير كلمة المرور، يمكنك تجاهل هذه الرسالة بأمان.<br/>
        If you didn't request a password reset, you can safely ignore this email.
      </p>
    </div>
  `;
  const text = `Smart Edu Password Reset Code for ${opts.fullName || 'Student'}: ${opts.code} (valid for 30 minutes).`;

  return sendEmailRaw({ to: opts.to, subject, html, text });
}

export async function sendVerificationEmail(opts: {
  to: string;
  fullName: string;
  code: string;
  lang?: 'ar' | 'en';
}): Promise<MailDeliveryResult> {
  const safeName = escapeHtml(opts.fullName || 'Student');
  const safeCode = escapeHtml(opts.code);
  const subject =
    opts.lang === 'ar'
      ? 'Smart Edu — رمز تأكيد البريد الإلكتروني'
      : 'Smart Edu — Verify Your Email Address';

  const html = `
    <div style="font-family: 'Cairo', 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #0D0A28; color: #F8FAFC; padding: 28px; border-radius: 16px; border: 1px solid #3B2F80;">
      <div style="font-size: 20px; font-weight: 800; color: #C4B5FD; margin-bottom: 12px;">Smart Edu</div>
      <h2 style="margin: 0 0 10px; font-size: 18px; color: #FFFFFF;">تأكيد الحساب · Email Verification</h2>
      <p style="margin: 0 0 14px; font-size: 14px; color: #CBD5E1; line-height: 1.6;">
        أهلاً بك ${safeName} في Smart Edu!<br/>
        لتفعيل حسابك والتأكد من ملكية البريد الإلكتروني، أدخل رمز التفعيل التالي (صالح لمدة 30 دقيقة):
      </p>
      <div style="margin: 18px 0; padding: 14px 20px; background: #1D1752; border: 1px solid #7C3AED; border-radius: 12px; text-align: center; font-size: 26px; font-weight: 800; letter-spacing: 5px; color: #34D399; font-family: monospace;">
        ${safeCode}
      </div>
      <p style="margin: 0; font-size: 12px; color: #94A3B8;">
        Welcome to Smart Edu! Enter this code to activate your student account.
      </p>
    </div>
  `;
  const text = `Smart Edu Email Verification Code for ${opts.fullName || 'Student'}: ${opts.code} (valid for 30 minutes).`;

  return sendEmailRaw({ to: opts.to, subject, html, text });
}

export async function sendStudentInviteEmail(opts: {
  to: string;
  fullName: string;
  tempPassword: string;
  loginUrl: string;
  ownerName: string;
}): Promise<MailDeliveryResult> {
  const safeName = escapeHtml(opts.fullName);
  const safeEmail = escapeHtml(opts.to);
  const safePass = escapeHtml(opts.tempPassword);
  const safeOwner = escapeHtml(opts.ownerName);
  const safeUrl = escapeHtml(opts.loginUrl);

  const html = `
    <div style="font-family: 'Cairo', 'Segoe UI', Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #0D0A28; color: #F8FAFC; padding: 28px; border-radius: 16px; border: 1px solid #3B2F80;">
      <div style="font-size: 20px; font-weight: 800; color: #C4B5FD; margin-bottom: 12px;">Smart Edu</div>
      <h2 style="margin: 0 0 10px; font-size: 18px; color: #FFFFFF;">تم إنشاء حسابك في Smart Edu</h2>
      <p style="margin: 0 0 14px; font-size: 14px; color: #CBD5E1; line-height: 1.6;">
        مرحباً ${safeName}، قام ${safeOwner} بتجهيز حسابك في منصة Smart Edu. يمكنك تسجيل الدخول الآن بالبيانات التالية:
      </p>
      <div style="margin: 14px 0; padding: 14px 18px; background: #17144D; border: 1px solid #4C1D95; border-radius: 12px; font-size: 14px; line-height: 1.8;">
        <div><strong>البريد الإلكتروني:</strong> <span style="color:#C4B5FD">${safeEmail}</span></div>
        <div><strong>كلمة المرور المؤقتة:</strong> <span style="color:#FDE047; font-family:monospace;">${safePass}</span></div>
      </div>
      <p style="margin: 16px 0;">
        <a href="${safeUrl}" style="display:inline-block;padding:11px 22px;background:#7C3AED;color:#FFFFFF;text-decoration:none;border-radius:10px;font-weight:700;">فتح المنصة وتسجيل الدخول</a>
      </p>
      <p style="margin: 0; font-size: 12px; color: #94A3B8;">يُنصح بتغيير كلمة المرور بعد أول تسجيل دخول من الإعدادات.</p>
    </div>
  `;
  const text = `Your Smart Edu account is ready. Login at ${opts.loginUrl} using email ${opts.to} and password ${opts.tempPassword}.`;

  return sendEmailRaw({
    to: opts.to,
    subject: 'Smart Edu — تم تجهيز حسابك للدخول إلى المنصة',
    html,
    text,
  });
}

export async function sendTestEmail(opts: { to: string; fullName: string }): Promise<MailDeliveryResult> {
  const safeName = escapeHtml(opts.fullName || 'Owner');
  return sendEmailRaw({
    to: opts.to,
    subject: 'Smart Edu — اختبار نجاح إرسال البريد الإلكتروني',
    html: `<div style="font-family:Arial,sans-serif;padding:20px;background:#0D0A28;color:#FFFFFF;border-radius:12px;">
      <h2 style="color:#34D399;margin-top:0;">تم تفعيل خدمة البريد بنجاح ✓</h2>
      <p>مرحباً ${safeName}، هذه رسالة تأكيد من منصة Smart Edu بأن إعدادات إرسال البريد الإلكتروني (استعادة كلمة المرور وتأكيد الحسابات) تعمل بنجاح.</p>
    </div>`,
    text: `Smart Edu email delivery test succeeded for ${opts.to}.`,
  });
}
