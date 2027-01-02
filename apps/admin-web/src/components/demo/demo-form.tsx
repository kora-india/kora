"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, Loader2 } from "lucide-react";
import { cn } from "@schoolos/utils";
import { BUSINESS } from "@/components/landing/landing-content";
import { sendEnquiry } from "@/lib/actions/enquiries";
import { EnquirySchema, type EnquiryInput } from "@/lib/enquiry-input";

// Text is 16px so iPhones don't zoom in when a field is tapped.
const controlClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 caret-violet-600 transition-colors placeholder:text-slate-500 hover:border-slate-400 focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-600/25 aria-[invalid=true]:border-red-600 aria-[invalid=true]:focus:ring-red-600/25";

const EMPTY: EnquiryInput = {
  name: "",
  schoolName: "",
  phone: "",
  email: "",
  city: "",
  studentCount: "",
  message: "",
  leaveEmpty: "",
};

export function DemoForm() {
  const id = useId();
  const [sent, setSent] = useState<EnquiryInput | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const thanks = useRef<HTMLHeadingElement>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EnquiryInput>({
    resolver: zodResolver(EnquirySchema),
    defaultValues: EMPTY,
  });

  // The form is gone, so a keyboard or screen reader moves to what replaced it.
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  const onSubmit = async (data: EnquiryInput) => {
    setProblem(null);
    try {
      const result = await sendEnquiry(data);
      if (result.error) setProblem(result.error);
      else setSent(data);
    } catch {
      setProblem(
        `Your details weren't sent. Check your internet and try again, or call us on ${BUSINESS.phone}.`,
      );
    }
  };

  if (sent) {
    return (
      <div className="py-6 text-center sm:py-10">
        <CircleCheck
          className="mx-auto h-12 w-12 text-violet-600"
          strokeWidth={1.75}
          aria-hidden
        />
        <h2
          ref={thanks}
          tabIndex={-1}
          className="mt-5 text-balance text-2xl font-bold tracking-tight text-slate-950 focus:outline-none"
        >
          Thank you, we have your details
        </h2>
        <p className="mx-auto mt-3 max-w-sm leading-relaxed text-slate-600">
          We&apos;ll call you on{" "}
          <span className="whitespace-nowrap font-semibold text-slate-900">
            {sent.phone}
          </span>{" "}
          about Kora for {sent.schoolName}.
        </p>
        <Link
          href="/"
          className="mt-8 inline-flex h-12 items-center justify-center rounded-xl border border-violet-200 px-6 text-base font-semibold text-violet-700 transition-colors hover:border-violet-300 hover:bg-violet-50"
        >
          Back to the home page
        </Link>
      </div>
    );
  }

  /** What ties a field to its label, its error and the form. */
  const field = (name: keyof EnquiryInput) => ({
    id: `${id}-${name}`,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
    ...register(name),
  });
  const label = (name: keyof EnquiryInput, text: string, optional = false) => (
    <label
      htmlFor={`${id}-${name}`}
      className="mb-1.5 block text-sm font-semibold text-slate-800"
    >
      {text}
      {optional && (
        <span className="font-normal text-slate-500"> (optional)</span>
      )}
    </label>
  );
  const error = (name: keyof EnquiryInput) =>
    errors[name] && (
      <p id={`${id}-${name}-error`} className="mt-1.5 text-sm text-red-700">
        {errors[name]?.message}
      </p>
    );

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2"
    >
      <div>
        {label("name", "Your name")}
        <input
          {...field("name")}
          autoComplete="name"
          className={cn(controlClass, "h-12")}
        />
        {error("name")}
      </div>
      <div>
        {label("phone", "Phone number")}
        <input
          {...field("phone")}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          className={cn(controlClass, "h-12")}
        />
        {error("phone")}
      </div>
      <div className="sm:col-span-2">
        {label("schoolName", "School name")}
        <input
          {...field("schoolName")}
          autoComplete="organization"
          className={cn(controlClass, "h-12")}
        />
        {error("schoolName")}
      </div>
      <div>
        {label("city", "City or town", true)}
        <input
          {...field("city")}
          autoComplete="address-level2"
          className={cn(controlClass, "h-12")}
        />
        {error("city")}
      </div>
      <div>
        {label("studentCount", "Number of students", true)}
        <input
          {...field("studentCount")}
          inputMode="numeric"
          autoComplete="off"
          className={cn(controlClass, "h-12")}
        />
        {error("studentCount")}
      </div>
      <div className="sm:col-span-2">
        {label("email", "Email", true)}
        <input
          {...field("email")}
          type="email"
          autoComplete="email"
          className={cn(controlClass, "h-12")}
        />
        {error("email")}
      </div>
      <div className="sm:col-span-2">
        {label("message", "What would you like to see or ask?", true)}
        <textarea
          {...field("message")}
          rows={4}
          className={cn(controlClass, "resize-y py-3 leading-relaxed")}
        />
        {error("message")}
      </div>

      {/* Off the page for people; programs that fill in every field are caught by it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px">
        <label htmlFor={`${id}-leaveEmpty`}>Leave this empty</label>
        <input
          id={`${id}-leaveEmpty`}
          tabIndex={-1}
          autoComplete="off"
          {...register("leaveEmpty")}
        />
      </div>

      <div className="sm:col-span-2">
        {problem && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800"
          >
            {problem}
          </p>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 text-base font-semibold text-white shadow-[0_10px_24px_-10px_rgba(124,58,237,0.75)] transition-colors hover:bg-violet-700 disabled:opacity-70"
        >
          {isSubmitting && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          )}
          {isSubmitting ? "Sending…" : "Send my details"}
        </button>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          We use these details only to reply to you. See our{" "}
          <Link
            href="/privacy"
            className="font-medium text-violet-700 underline-offset-4 hover:underline"
          >
            privacy policy
          </Link>
          .
        </p>
      </div>
    </form>
  );
}
