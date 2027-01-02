import { z } from "zod";

/**
 * What the "Book a demo" form asks for. The form and the server check the
 * same rules. Every field is text, as the browser sends it; only the name,
 * the school and the phone number are required.
 */
export const EnquirySchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100, "Too long"),
  schoolName: z
    .string()
    .trim()
    .min(2, "Enter your school's name")
    .max(150, "Too long"),
  phone: z
    .string()
    .trim()
    .max(20, "Enter one phone number")
    // A landline with its STD code is fine: many offices have only that.
    .refine((v) => {
      const digits = v.replace(/\D/g, "").length;
      return /^[+\d\s()-]+$/.test(v) && digits >= 10 && digits <= 14;
    }, "Enter a 10-digit phone number"),
  email: z
    .string()
    .trim()
    .max(200, "Too long")
    .refine(
      (v) => v === "" || z.string().email().safeParse(v).success,
      "Check the email address",
    ),
  city: z.string().trim().max(100, "Too long"),
  studentCount: z
    .string()
    .trim()
    .regex(/^\d{0,5}$/, "Enter a number, such as 350"),
  message: z.string().trim().max(2000, "Keep it under 2,000 characters"),
  /** Hidden from people; only programs that fill in every field write here. */
  leaveEmpty: z.string().optional(),
});

export type EnquiryInput = z.infer<typeof EnquirySchema>;
