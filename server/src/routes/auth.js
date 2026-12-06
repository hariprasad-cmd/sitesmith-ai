import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { User } from '../models/User.js';
import { HttpError } from '../middleware/errors.js';
import { clearAuthCookie, requireAuth, setAuthCookie } from '../middleware/auth.js';
import { config } from '../config.js';

const router = Router();

// Slow down password guessing: 20 attempts per 15 minutes per IP.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many attempts, please try again in a few minutes' },
});

const email = z.string().trim().toLowerCase().pipe(z.email('Please enter a valid email'));

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  email,
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
});

const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required'),
});

router.post('/register', authLimiter, async (req, res) => {
  const { name, email, password } = registerSchema.parse(req.body);
  if (await User.exists({ email })) throw new HttpError(409, 'An account with this email already exists');

  // bcrypt adds a random salt and is deliberately slow, so leaked hashes are hard to crack.
  const hash = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email, password: hash });

  setAuthCookie(res, user._id);
  res.status(201).json({ user });
});

router.post('/login', authLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await User.findOne({ email }).select('+password');
  // Same message for "no such user" and "wrong password" so attackers can't
  // find out which emails are registered.
  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw new HttpError(401, 'Invalid email or password');
  }
  setAuthCookie(res, user._id);
  res.json({ user });
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError(401, 'Account not found');
  res.json({ user });
});

export default router;
