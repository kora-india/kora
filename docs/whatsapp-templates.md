# WhatsApp message templates

Kora sends parents four messages. WhatsApp only delivers a business message that starts a conversation if it uses a template Meta has approved, so each one below has to be submitted once in **WhatsApp Manager → Message templates → Create template**.

For every template:

- **Category:** Utility. These are updates about something the parent already has, a fee or an attendance record, not marketing.
- **Language:** English.
- **Name:** exactly as written. The app sends by name.
- **Body and footer:** copy them exactly, including `{{1}}`, `{{2}}` and so on. Meta asks for a sample value for each `{{n}}`; use the samples given.
- **Header and buttons:** none.

The app's copy is in `apps/admin-web/src/lib/whatsapp/templates.ts`, and a test fails if this file and that one disagree. If you change a template there, submit the new wording to Meta and update this file.

---

## kora_fee_receipt

Sent as soon as a payment is recorded.

**Body**

```
Message from {{1}}: we have received ₹{{2}} for {{3}} on {{4}}. Receipt number: {{5}}. Thank you.
```

**Footer**

```
Sent by Kora Schools. Reply STOP to unsubscribe.
```

**Samples:** {{1}} Delhi Public School · {{2}} 1,500 · {{3}} Priya Sharma · {{4}} 10 Jun 2026 · {{5}} RCP-2026-00042

---

## kora_fee_due

Sent 3 days before a bill's due date, if it isn't fully paid.

**Body**

```
Message from {{1}}: fees of ₹{{2}} for {{3}} are due on {{4}}. Please pay by the due date. If you have already paid, please ignore this message.
```

**Footer**

```
Sent by Kora Schools. Reply STOP to unsubscribe.
```

**Samples:** {{1}} Delhi Public School · {{2}} 1,500 · {{3}} Priya Sharma · {{4}} 10 Jun 2026

---

## kora_fee_overdue

Sent 3 days and 10 days after the due date, if still unpaid.

**Body**

```
Message from {{1}}: fees of ₹{{2}} for {{3}} were due on {{4}} and are still unpaid. Please pay at the earliest. If you have already paid, please ignore this message.
```

**Footer**

```
Sent by Kora Schools. Reply STOP to unsubscribe.
```

**Samples:** {{1}} Delhi Public School · {{2}} 1,500 · {{3}} Priya Sharma · {{4}} 10 Jun 2026

---

## kora_absent

Sent at 11 AM on a school day, for students marked absent that day.

**Body**

```
Message from {{1}}: {{2}} was marked absent on {{3}}. If this is unexpected, please contact the school.
```

**Footer**

```
Sent by Kora Schools. Reply STOP to unsubscribe.
```

**Samples:** {{1}} Delhi Public School · {{2}} Priya Sharma · {{3}} 10 Jun 2026
