import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const registerSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(2, 'Full name is required'),
  role: z
    .enum([
      'store_admin',
      'store_manager',
      'inventory_staff',
      'packer',
      'admin',
      'owner',
      'manager',
      'cashier',
      'delivery_boy',
    ])
    .default('cashier'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
});

export const publicSignupSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required (min 2 characters)').max(150),
    email: z.string().trim().email('Invalid email address').max(255),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9\s-]{7,15}$/, 'Enter a valid mobile number')
      .optional()
      .or(z.literal('')),
    countryCode: z.string().trim().min(1).max(10).default('+91'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128),
    confirmPassword: z.string().min(1, 'Confirm password is required'),
    termsAccepted: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms and Privacy Policy' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type PublicSignupInput = z.infer<typeof publicSignupSchema>;

