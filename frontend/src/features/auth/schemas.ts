import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    full_name: z.string().trim().min(2, "Enter your full name").max(150, "Name is too long"),
    email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
    phone_number: z.string().trim().max(32, "Phone number is too long").optional().or(z.literal("")),
    password: z.string().min(8, "Use at least 8 characters").max(128, "Password is too long"),
    confirm_password: z.string().min(1, "Confirm your password"),
    accept_terms: z.boolean().refine((value) => value === true, { message: "You must accept the Terms and Privacy Policy" }),
  })
  .refine((values) => values.password === values.confirm_password, {
    path: ["confirm_password"],
    message: "Passwords do not match",
  });
export type RegisterValues = z.infer<typeof registerSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
});
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: z.string().min(8, "Use at least 8 characters"),
    confirm_password: z.string().min(1, "Confirm your password"),
  })
  .refine((values) => values.password === values.confirm_password, {
    path: ["confirm_password"],
    message: "Passwords do not match",
  });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name"),
  phone_number: z.string().trim().max(32).optional().or(z.literal("")),
  notify_outbid: z.boolean(),
  notify_bid_accepted: z.boolean(),
  notify_auction_start: z.boolean(),
  notify_results: z.boolean(),
});
export type ProfileValues = z.infer<typeof profileSchema>;
