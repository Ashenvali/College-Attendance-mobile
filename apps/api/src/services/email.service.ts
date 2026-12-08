let transporter: any = null;

async function getTransporter(): Promise<any> {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || 'no-reply@college.edu';

  if (!host || !user || !pass) {
    // Development fallback - log to console instead of sending email
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      return {
        sendMail: async (options: any) => {
          console.log('=== DEVELOPMENT EMAIL (SMTP not configured) ===');
          console.log('To:', options.to);
          console.log('Subject:', options.subject);
          console.log('Text:', options.text);
          console.log('HTML:', options.html);
          console.log('===============================================');
          return { messageId: 'dev-' + Date.now() };
        }
      };
    }
    throw new Error('SMTP_HOST, SMTP_USER, and SMTP_PASS must be configured for email delivery');
  }

  // Try to import nodemailer dynamically
  let nodemailer: any;
  try {
    nodemailer = await import('nodemailer');
  } catch {
    throw new Error('nodemailer package not installed. Run: npm install nodemailer');
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    rateDelta: 1000,
    rateLimit: 10,
    logger: process.env.NODE_ENV === 'development',
    debug: process.env.NODE_ENV === 'development',
  });

  return transporter;
}

export async function sendEmail(to: string, subject: string, html: string, text?: string): Promise<void> {
  const tx = await getTransporter();
  const from = process.env.SMTP_FROM || 'no-reply@college.edu';
  await tx.sendMail({ from, to, subject, html, text });
}

export async function sendPasswordResetOTP(email: string, otp: string, expiresMinutes: number): Promise<void> {
  const subject = 'Your Password Reset OTP - BITS Kurnool';
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 24px;">
  <div style="background: linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%); border-radius: 12px; padding: 32px; text-align: center; margin-bottom: 24px;">
    <h1 style="color: white; margin: 0; font-size: 24px;">BITS Kurnool</h1>
    <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0;">College Management System</p>
  </div>
  <div style="background: #f8fafc; border-radius: 8px; padding: 24px; border: 1px solid #e2e8f0;">
    <h2 style="margin: 0 0 16px; font-size: 20px; color: #1e293b;">Password Reset Request</h2>
    <p style="margin: 0 0 16px;">You requested a password reset for your account. Use the OTP below to verify your identity:</p>
    <div style="background: white; border: 2px solid #3b82f6; border-radius: 8px; padding: 20px; text-align: center; margin: 24px 0;">
      <span style="font-size: 32px; font-weight: 700; color: #1e3a8a; letter-spacing: 8px; font-family: monospace;">${otp}</span>
    </div>
    <p style="margin: 16px 0 0; font-size: 14px; color: #64748b;">This OTP expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.</p>
    <p style="margin: 16px 0 0; font-size: 14px; color: #64748b;">If you didn't request this, please ignore this email or contact support.</p>
  </div>
  <p style="text-align: center; margin-top: 24px; font-size: 12px; color: #94a3b8;">© ${new Date().getFullYear()} BITS Kurnool. All rights reserved.</p>
</body>
</html>`;
  const text = `Your password reset OTP is: ${otp}. It expires in ${expiresMinutes} minutes. If you didn't request this, please ignore.`;
  await sendEmail(email, subject, html, text);
}

export async function sendPasswordResetSuccess(email: string): Promise<void> {
  const subject = 'Password Reset Successful - BITS Kurnool';
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 24px;">
  <div style="background: linear-gradient(135deg, #059669 0%, #10b981 100%); border-radius: 12px; padding: 32px; text-align: center; margin-bottom: 24px;">
    <h1 style="color: white; margin: 0; font-size: 24px;">BITS Kurnool</h1>
    <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0;">College Management System</p>
  </div>
  <div style="background: #f0fdf4; border-radius: 8px; padding: 24px; border: 1px solid #bbf7d0;">
    <h2 style="margin: 0 0 16px; font-size: 20px; color: #065f46;">Password Successfully Reset</h2>
    <p style="margin: 0 0 16px;">Your password has been changed successfully.</p>
    <p style="margin: 0 0 16px; color: #64748b;">If you didn't make this change, please contact support immediately.</p>
  </div>
  <p style="text-align: center; margin-top: 24px; font-size: 12px; color: #94a3b8;">© ${new Date().getFullYear()} BITS Kurnool. All rights reserved.</p>
</body>
</html>`;
  const text = 'Your password has been reset successfully. If you did not make this change, contact support immediately.';
  await sendEmail(email, subject, html, text);
}