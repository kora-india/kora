# SchoolOS — Subscription Plans, Restrictions & Plan Validity Guide

This document defines the official product specifications, tier restrictions, enforcement architecture, plan validity lifecycles, and free trial functionality for the **SchoolOS** multi-tenant SaaS platform.

---

## 1. Overview & Business Model

SchoolOS operates as a B2B SaaS subscription platform designed for educational institutions across India and emerging markets. It employs a **Tiered Subscription Model** tailored to institution size. There is no free plan.

- **3-Month Free Trial**: Every new school starts a 3-month free trial of Basic or Pro. Starting it sets up a Razorpay AutoPay mandate (UPI first; card or net banking above UPI's ₹15,000 limit), which first charges when the trial ends.
- **Predictable Tiered Pricing**: Monthly and yearly prices for each plan, set by the super admin in `/subscriptions` (yearly defaults to 20% off twelve months).
- **Enterprise Customization**: White-label subdomains, dedicated database isolation, and custom multi-branch rollouts.

---

## 2. Subscription Tiers & Feature Matrix

| Feature / Limit                 | Basic Plan (`BASIC`)          | Pro Plan (`PRO`)               | Enterprise (`ENTERPRISE`)              |
| :------------------------------ | :---------------------------- | :----------------------------- | :------------------------------------- |
| **Target Audience**             | Primary & Middle schools      | Established K-12 schools       | School networks & chains (coming soon) |
| **Pricing (Monthly)**           | **₹999** / month              | **₹1,999** / month             | **₹4,999** / month                     |
| **Pricing (Annual)**            | **₹9,590** / year _(20% off)_ | **₹19,190** / year _(20% off)_ | **₹47,990** / year _(20% off)_         |
| **Active Students**             | Max **500** students          | Max **2,000** students         | **Unlimited**                          |
| **Teaching Staff**              | Max **20** teachers           | Max **100** teachers           | **Unlimited**                          |
| **Active Classes**              | Max **20** classes            | Max **60** classes             | **Unlimited**                          |
| **Daily Attendance**            | ✅ Included                   | ✅ Included                    | ✅ Included                            |
| **Assignments & Notices**       | ✅ Included                   | ✅ Included                    | ✅ Included                            |
| **Fee Management**              | Class Fee Structures          | Automated Invoicing & Dues     | Multi-session Ledger                   |
| **Examinations & Report Cards** | ❌ None                       | ✅ CBSE 9-Point & Percentage   | ✅ Custom Grading Schemes              |
| **Timetable Generator**         | ❌ None                       | ✅ Auto Constraint Solver      | ✅ Multi-Branch Matrix                 |
| **Transport & Fleet**           | ❌ None                       | ✅ Routes, Stops, Invoicing    | ✅ Custom GPS & Manifests              |
| **Advanced Analytics**          | ❌ Disabled                   | ✅ Cohorts & Cash Flows        | ✅ Multi-Branch Benchmarks             |
| **Online Payment Gateway**      | ❌ None                       | ✅ Razorpay / UPI Integration  | ✅ Dedicated Merchant ID               |
| **Custom Branding**             | ❌ SchoolOS Badge             | ❌ Standard Subdomain          | ✅ Custom Domain & Logo                |
| **Support SLA**                 | Email (24-hour SLA)           | Priority Chat & Phone          | Dedicated Account Mgr (99.9%)          |

Prices shown are the defaults; the super admin can change every price, limit and module in `/subscriptions`. Enterprise is marked **coming soon**: it is listed but can't be chosen until the super admin opens it. A new price applies to new AutoPay sign-ups; existing mandates keep the price they were approved at.

---

## 3. Plan Restrictions & Enforcement Architecture

### 3.1 Database Representation

The limits are modeled via the `PlanLimit` entity in `schema.prisma` with fallback values defined in application code:

```prisma
model Subscription {
  id                 String             @id @default(cuid())
  schoolId           String             @unique
  plan               SubscriptionPlan   @default(BASIC)
  status             SubscriptionStatus @default(TRIAL)
  trialEndsAt        DateTime?
  currentPeriodStart DateTime?
  currentPeriodEnd   DateTime?
  cancelledAt        DateTime?
  cancelReason       String?
  createdAt          DateTime           @default(now())
  updatedAt          DateTime           @updatedAt
  school             School             @relation(fields: [schoolId], references: [id], onDelete: Cascade)

  @@map("subscriptions")
}

model PlanLimit {
  id               String           @id @default(cuid())
  plan             SubscriptionPlan @unique
  maxStudents      Int
  maxTeachers      Int
  maxClasses       Int
  analyticsEnabled Boolean          @default(false)
  customBranding   Boolean          @default(false)
  prioritySupport  Boolean          @default(false)

  @@map("plan_limits")
}
```

### 3.2 Server-Side Quota Enforcement Guardrails

Resource creation mutations (`createStudent`, `createTeacher`, `createClass`, batch CSV imports) are guarded at the server-action level in `apps/admin-web/src/lib/plan-limits.ts`:

```typescript
// Student Quota Enforcement
export async function checkStudentLimit(
  schoolId: string,
): Promise<{ allowed: boolean; current: number; max: number; plan: string }> {
  const school = await prisma.school.findUnique({
    where: { id: schoolId },
    select: {
      plan: true,
      _count: { select: { students: { where: { isActive: true } } } },
    },
  });
  if (!school) return { allowed: false, current: 0, max: 0, plan: "BASIC" };

  const limits = await getPlanLimits(school.plan);
  const current = school._count.students;
  return {
    allowed: current < limits.maxStudents,
    current,
    max: limits.maxStudents,
    plan: school.plan,
  };
}
```

- **Active-Only Count**: Inactive/archived students or past teachers do not count against the school's licensed quota.
- **Fail-Safe Fallbacks**: If the `PlanLimit` database row is temporarily unavailable, static fallback constants ensure uninterrupted service while continuing to protect platform resources.
- **User-Facing Feedback**: When an administrator attempts to exceed a quota, the API responds with a descriptive message prompting an upgrade:
  > _"You've reached the Basic plan limit of 500 students. Upgrade your plan to add more."_

---

## 4. Plan Validity & Subscription Lifecycle

### 4.1 State Machine

Each school's subscription progresses through the following finite lifecycle states:

```mermaid
stateDiagram-v2
    [*] --> TRIAL: School Onboarded with AutoPay (3 Months)
    TRIAL --> ACTIVE: AutoPay's First Charge
    TRIAL --> PAST_DUE: First Charge Pending (7-Day Grace)
    TRIAL --> EXPIRED: Trial Ends With AutoPay Turned Off

    ACTIVE --> ACTIVE: Monthly/Annual Renewal
    ACTIVE --> PAST_DUE: Payment Gateway Failure
    PAST_DUE --> ACTIVE: Retry Payment Success
    PAST_DUE --> EXPIRED: Grace Period Ends (7 Days)

    ACTIVE --> CANCELLED: Explicit Cancellation
    EXPIRED --> ACTIVE: Reactivation Payment
    EXPIRED --> [*]: Data Retention Purge (90 Days)
```

### 4.2 Status Definitions & System Behavior

| Subscription Status | Definition                                                                                 | Access Level                                                         | Administrative Action Required                     |
| :------------------ | :----------------------------------------------------------------------------------------- | :------------------------------------------------------------------- | -------------------------------------------------- |
| **`TRIAL`**         | 3-month free trial of the plan chosen at sign-up, with an approved AutoPay mandate.        | That plan's entitlements.                                            | None; AutoPay charges at `trialEndsAt`.            |
| **`ACTIVE`**        | Paid subscription within valid billing cycle (`currentPeriodStart` to `currentPeriodEnd`). | Standard tier entitlements based on `plan`.                          | Automated monthly/annual invoice generation.       |
| **`PAST_DUE`**      | Recurring billing card failed or payment is pending.                                       | **Full access** during 7-day grace period; warning banner displayed. | Update billing details or complete payment.        |
| **`EXPIRED`**       | Trial ended or grace period expired without payment.                                       | **Restricted / Read-Only** or redirected to `/suspended`.            | Choose plan to restore full administrative access. |
| **`CANCELLED`**     | Explicitly terminated by school admin or super admin.                                      | Access active until end of current billing cycle; then suspended.    | Contact support to reactivate.                     |

### 4.3 Validity Window Calculation

- **Monthly Billing**: `currentPeriodEnd = currentPeriodStart + 1 Month`
- **Annual Billing**: `currentPeriodEnd = currentPeriodStart + 1 Year`
- **Grace Period**: 7 calendar days added following failed renewal before changing status to `EXPIRED`.
- **System Route Guard**: If `school.isActive === false` or status is `EXPIRED`, the Next.js layout redirects unauthenticated/expired routes to `/suspended` or `/subscriptions/upgrade`.

---

## 5. Free Trial & AutoPay

### 5.1 Trial Initialization

When a new school registers (setup's last step, "Choose your plan"):

1. The admin picks Basic or Pro and monthly or yearly billing. Enterprise shows as coming soon.
2. "Start 3-month free trial" creates a Razorpay subscription (`POST /api/payment/subscribe`, purpose `SETUP`) whose `start_at` is three calendar months away, and opens Checkout to approve the mandate. Razorpay takes a ₹5 check and refunds it.
3. On approval, `POST /api/school/create` verifies Checkout's signature and inserts:
   - `School.plan`: the chosen plan
   - `Subscription.status`: `"TRIAL"`, with `trialEndsAt` and `currentPeriodEnd` set to the mandate's `start_at`
   - `billingCycle`, `razorpaySubscriptionId` and `mandateStatus = "authenticated"`

### 5.2 Charges and Webhooks

Razorpay posts subscription events to `/api/payment/webhook`, signed with `RAZORPAY_WEBHOOK_SECRET`:

- `subscription.charged` moves the school to `ACTIVE` and sets the paid period from Razorpay's `current_start`/`current_end`. Events can repeat or arrive out of order; a charge only ever moves the period forward.
- `subscription.pending` and `halted` record a failing mandate. The school keeps working for the 7-day grace period (`PAST_DUE`), then expires.
- `subscription.cancelled`, `completed` and `expired` record that AutoPay stopped; the school keeps any trial or paid time it has left.

From Billing, an admin can switch plan or cycle, or turn AutoPay off (`POST /api/payment/cancel`). Every switch is a new mandate, and the old one is cancelled. What it costs is decided by `quoteSwitch` (`apps/admin-web/src/lib/plan-switch.ts`), which both the Billing page and `POST /api/payment/subscribe` use:

- **Bigger plan in paid time**: paid at the switch. The school pays the new plan's price less the unused days of what it has paid (`Subscription.paidAmount`), and a full month or year starts that day. Example: a year of Basic (₹9,590) with half its days left is worth about ₹4,795, so Pro yearly costs ₹19,190 − ₹4,795 = ₹14,395. Razorpay takes it as an upfront amount (`addons`) on a subscription whose `start_at` is the end of the new period.
- **Pro monthly during a paid year**: refused until the paid year ends. Pro yearly is offered instead.
- **Trial, smaller plan, or another cycle of the same plan**: nothing to pay now. The first charge comes when the current time runs out.
- **No record of what was paid** (a period set by hand): refused, and the admin is asked to contact support.

### 5.3 In-App Trial Indicators

- The top bar shows "{Plan} trial · Nd left", linking to Billing.
- A school whose trial ended with AutoPay off is sent to `/expired`, which asks it to turn AutoPay on again.

---

## 6. Super Admin Plan Management & Overrides

Super Administrators (`SUPER_ADMIN`) have comprehensive global control via `/subscriptions`:

- **1-Click Plan Switching**: Upgrade or downgrade any school instantly without requiring payment gateway callbacks.
- **Custom Quota Overrides**: Ability to adjust `maxStudents` or `maxTeachers` individually for special partner institutions.
- **Manual Offline Payments**: Recording offline wire transfers (NEFT/RTGS/Cheque) to mark subscriptions `ACTIVE` with custom expiry dates.
- **Subscription Audit Log**: Complete history of plan transitions, payment identifiers, and cancellation reasons.
