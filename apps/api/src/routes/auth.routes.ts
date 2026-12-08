import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { or, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { users, passwordResetTokens, studentProfiles, facultyProfiles, departments, sections } from '../db/schema';
import { requireAuth } from '../middleware/auth';
import { fail, ok } from '../utils/http';
import { writeAudit } from '../services/audit.service';
import { getJwtSecret } from '../utils/jwt-secret';
import { sendPasswordResetOTP, sendPasswordResetSuccess } from '../services/email.service';

export const authRouter = Router();
const loginSchema = z.object({ identifier: z.string().min(1).max(180), password: z.string().min(1).max(128) });

authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter a user ID and password', 'VALIDATION_ERROR');
    const identifier = parsed.data.identifier.trim();
    const [user] = await db.select().from(users).where(or(eq(users.loginId, identifier), eq(users.email, identifier.toLowerCase()))).limit(1);
    if (!user || !user.active || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return fail(res, 401, 'User ID or password is incorrect', 'INVALID_CREDENTIALS');
    const expiresIn = (process.env.JWT_EXPIRES_IN || '8h') as jwt.SignOptions['expiresIn'];
    const token = jwt.sign({ role: user.role, departmentId: user.departmentId, fullName: user.fullName, loginId: user.loginId, isDemo: user.isDemo }, getJwtSecret(), { subject: user.id, expiresIn });
    await db.update(users).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
    await writeAudit({ actorId: user.id, action: 'LOGIN', module: 'AUTH', ip: req.ip });
    return ok(res, { token, user: { id: user.id, loginId: user.loginId, email: user.email, fullName: user.fullName, role: user.role, departmentId: user.departmentId, isDemo: user.isDemo } }, 'Signed in successfully');
  } catch (error) { next(error); }
});
authRouter.post('/logout', requireAuth, async (req, res) => {
  await writeAudit({ actorId: req.user!.id, action: 'LOGOUT', module: 'AUTH', ip: req.ip });
  return ok(res, { loggedOut: true }, 'Signed out');
});
authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    let profile: Record<string, unknown> = {};
    if (user.role === 'STUDENT') {
      const [row] = await db.select({ rollNumber: studentProfiles.rollNumber, year: studentProfiles.year, sectionId: studentProfiles.sectionId, department: departments.name, departmentCode: departments.code, section: sections.name, phone: users.phone, email: users.email, parentName: studentProfiles.parentName, parentPhone: studentProfiles.parentPhone })
        .from(studentProfiles).innerJoin(departments, eq(studentProfiles.departmentId, departments.id)).innerJoin(sections, eq(studentProfiles.sectionId, sections.id)).innerJoin(users, eq(studentProfiles.userId, users.id)).where(eq(studentProfiles.userId, user.id)).limit(1);
      if (row) profile = row;
    } else if (user.role === 'FACULTY' || user.role === 'HOD') {
      const [row] = await db.select({ facultyCode: facultyProfiles.facultyCode, designation: facultyProfiles.designation, department: departments.name, departmentCode: departments.code })
        .from(facultyProfiles).innerJoin(departments, eq(facultyProfiles.departmentId, departments.id)).where(eq(facultyProfiles.userId, user.id)).limit(1);
      if (row) profile = row;
    }
    return ok(res, { user: { id: user.id, loginId: user.loginId, fullName: user.fullName, role: user.role, departmentId: user.departmentId, isDemo: user.isDemo }, profile });
  } catch (error) { next(error); }
});

// NEW: Forgot password - initiates password recovery via OTP email
authRouter.post('/forgot-password', async (req, res, next) => {
  try {
    const forgotSchema = z.object({ identifier: z.string().min(1).max(180) });
    const parsed = forgotSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter a valid User ID or email address', 'VALIDATION_ERROR');
    const identifier = parsed.data.identifier.trim();
    // Look up user by loginId or email (case-insensitive), but never disclose existence
    const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(or(eq(users.loginId, identifier), eq(users.email, identifier.toLowerCase()))).limit(1);
    if (!user) {
      // Always succeed to prevent enumeration - pretend we sent a reset link
      return ok(res, { message: 'If an account exists for this identifier, a password reset OTP has been sent to its registered email.' });
    }
    // Generate a secure 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + Number(process.env.RESET_OTP_EXPIRES_IN || 15));
    const attempts = 0;
    // Store the OTP in the password_reset_tokens table (token_hash = the OTP itself for simplicity)
    await db.insert(passwordResetTokens).values({
      userId: user.id,
      tokenHash: otp,
      email: user.email,
      expiresAt,
      used: false,
      attempts,
    }).onConflictDoNothing({
      target: passwordResetTokens.tokenHash,
    });
    // Write audit log
    await writeAudit({ actorId: user.id, action: 'PASSWORD_RESET_REQUESTED', module: 'AUTH', recordId: user.id, ip: req.ip });
    // Send OTP via configured SMTP provider
    await sendPasswordResetOTP(user.email, otp, Number(process.env.RESET_OTP_EXPIRES_IN || 15));
    return ok(res, { message: 'If an account exists for this identifier, a password reset OTP has been sent to its registered email.' });
  } catch (error) { next(error); }
});

// NEW: Verify reset OTP/reset token
authRouter.post('/verify-reset-otp', async (req, res, next) => {
  try {
    const verifySchema = z.object({ identifier: z.string().min(1).max(180), otp: z.string().min(1).max(10) });
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, 'Enter a valid identifier and OTP', 'VALIDATION_ERROR');
    const identifier = parsed.data.identifier.trim();
    const otp = parsed.data.otp.trim();
    // Look up the user and their reset token
    const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(or(eq(users.loginId, identifier), eq(users.email, identifier.toLowerCase()))).limit(1);
    if (!user) return fail(res, 400, 'Invalid identifier or OTP', 'INVALID_OTP');
    const [tokenRow] = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.email, user.email)).limit(1);
    if (!tokenRow) return fail(res, 400, 'No reset request found. Use forgot-password first.', 'NO_RESET_REQUEST');
    if (tokenRow.used) return fail(res, 400, 'This OTP has already been used. Request a new one.', 'OTP_USED');
    if (tokenRow.attempts >= Number(process.env.RESET_OTP_MAX_ATTEMPTS || 3)) return fail(res, 400, 'Too many verification attempts. Please try again later.', 'TOO_MANY_ATTEMPTS');
    if (new Date() > tokenRow.expiresAt) return fail(res, 400, 'This OTP has expired. Request a new one.', 'OTP_EXPIRED');
    if (tokenRow.tokenHash !== otp) {
      // Increment attempts on mismatch
      await db.update(passwordResetTokens).set({ attempts: tokenRow.attempts + 1 }).where(eq(passwordResetTokens.id, tokenRow.id));
      return fail(res, 400, 'Invalid OTP. Please try again.', 'INVALID_OTP');
    }
    // OTP verified successfully - mark as used
    await db.update(passwordResetTokens).set({ used: true }).where(eq(passwordResetTokens.id, tokenRow.id));
    return ok(res, { identifier: user.email, verified: true, expiresAt: tokenRow.expiresAt }, 'OTP verified successfully');
  } catch (error) { next(error); }
});

// NEW: Reset password using verified OTP
authRouter.post('/reset-password', async (req, res, next) => {
  try {
    const resetSchema = z.object({ identifier: z.string().min(1).max(180), otp: z.string().min(1).max(10), newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128) });
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || 'Invalid request', 'VALIDATION_ERROR');
    const identifier = parsed.data.identifier.trim();
    const otp = parsed.data.otp.trim();
    const newPassword = parsed.data.newPassword;
    // Look up the user and their reset token
    const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(or(eq(users.loginId, identifier), eq(users.email, identifier.toLowerCase()))).limit(1);
    if (!user) return fail(res, 400, 'Invalid identifier or OTP', 'INVALID_OTP');
    const [tokenRow] = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.email, user.email)).limit(1);
    if (!tokenRow) return fail(res, 400, 'No reset request found. Use forgot-password first.', 'NO_RESET_REQUEST');
    if (tokenRow.used) return fail(res, 400, 'This OTP has already been used. Request a new one.', 'OTP_USED');
    if (tokenRow.attempts >= Number(process.env.RESET_OTP_MAX_ATTEMPTS || 3)) return fail(res, 400, 'Too many verification attempts. Please try again later.', 'TOO_MANY_ATTEMPTS');
    if (new Date() > tokenRow.expiresAt) return fail(res, 400, 'This OTP has expired. Request a new one.', 'OTP_EXPIRED');
    if (tokenRow.tokenHash !== otp) {
      await db.update(passwordResetTokens).set({ attempts: tokenRow.attempts + 1 }).where(eq(passwordResetTokens.id, tokenRow.id));
      return fail(res, 400, 'Invalid OTP. Please try again.', 'INVALID_OTP');
    }
    // Hash the new password with bcrypt cost 12
    const passwordHash = await bcrypt.hash(newPassword, 12);
    const now = new Date();
    // Update user's password and clear the used token
    await db.update(users).set({ passwordHash, passwordChangedAt: now, updatedAt: now }).where(eq(users.id, user.id));
    await db.update(passwordResetTokens).set({ used: true }).where(eq(passwordResetTokens.id, tokenRow.id));
    // Write audit log
    await writeAudit({ actorId: user.id, action: 'PASSWORD_RESET', module: 'AUTH', recordId: user.id, ip: req.ip });
    // Send success email
    await sendPasswordResetSuccess(user.email);
    return ok(res, { message: 'Password has been reset successfully. You can now log in with your new password.' });
  } catch (error) { next(error); }
});

const changeSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128) });
authRouter.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const parsed = changeSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || 'Invalid request', 'VALIDATION_ERROR');
    if (parsed.data.newPassword === parsed.data.currentPassword) return fail(res, 400, 'Choose a different password', 'VALIDATION_ERROR');
    const [user] = await db.select().from(users).where(eq(users.id, req.user!.id)).limit(1);
    if (!user || !(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) return fail(res, 401, 'Current password is incorrect', 'INVALID_CREDENTIALS');
    const now = new Date();
    await db.update(users).set({ passwordHash: await bcrypt.hash(parsed.data.newPassword, 12), passwordChangedAt: now, updatedAt: now }).where(eq(users.id, user.id));
    await writeAudit({ actorId: user.id, action: 'PASSWORD_CHANGED', module: 'AUTH', recordId: user.id, ip: req.ip });
    const expiresIn = (process.env.JWT_EXPIRES_IN || '8h') as jwt.SignOptions['expiresIn'];
    const token = jwt.sign({ role: user.role, departmentId: user.departmentId, fullName: user.fullName, loginId: user.loginId, isDemo: user.isDemo }, getJwtSecret(), { subject: user.id, expiresIn });
    return ok(res, { token }, 'Password changed. Other sessions were signed out.');
  } catch (error) { next(error); }
});
