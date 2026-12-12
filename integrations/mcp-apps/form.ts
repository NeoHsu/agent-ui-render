import { z } from "zod";
import { fieldTypes, type FormSpec } from "../shared/form.ts";

// This schema describes tool arguments for discovery. The matching Rust
// validator checks field semantics, cross-references, dates and resource bounds.
const field = z.strictObject({
  type: z.enum(fieldTypes),
  label: z.string().describe("Unique visible label including unit, if applicable"),
  required: z.boolean().optional(),
  options: z.array(z.string()).optional().describe("1–20 choices for select, radio, multi only"),
  initial: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
    .optional()
    .describe("Matching value; strings for choices, ISO YYYY-MM-DD for date, arrays for multi/dateRange"),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional().describe("Numeric fields only; include min with step"),
});
const index = z.int().nonnegative().describe("Zero-based field index");
const growth = z.strictObject({
  kind: z.literal("growth"),
  unit: z.string(),
  base: index.describe("Index of starting amount (number or slider)"),
  rate: index.describe("Index of monthly growth in percentage points, e.g. 10 for 10%"),
  months: index.describe("Index of whole months (1–60); use number, slider or digit-string options"),
});
const filter = z.strictObject({
  kind: z.literal("filter"),
  unit: z.string(),
  category: index.optional().describe("Index of multi, select or radio with all categories as options"),
  range: index.optional().describe("Index of inclusive dateRange"),
  rows: z
    .array(z.tuple([z.string(), z.string(), z.number()]))
    .describe("Full source: [YYYY-MM-DD, category, amount]"),
});
export const formSchema = z.strictObject({
  title: z.string(),
  fields: z.array(field).min(1).max(12),
  preview: z
    .union([growth, filter])
    .optional()
    .describe("Optional local compound growth or sum by date with category and/or date filters"),
}) satisfies z.ZodType<FormSpec>;
