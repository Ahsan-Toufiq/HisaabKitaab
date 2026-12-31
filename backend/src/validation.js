import { z } from 'zod';

export const uuid = z.uuid();
export const month = z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/, 'Use a month between 2000 and 2099.');
export const date = z.iso.date().refine(value => value.startsWith('20'), 'Enter a date between 2000 and 2099.');
export const cents = z.number().int().min(0).max(9999999999);
export const password = z.string().min(10).max(128);
const normalizedLogin = z.string().trim().toLowerCase();
export const username = normalizedLogin.regex(/^[a-z0-9][a-z0-9_.-]{1,119}$/,
  'Use 2–120 characters. Start with a letter or number and use only letters, numbers, periods, underscores, or hyphens.');
// Existing accounts may have been created with an email-shaped username.
export const login = normalizedLogin.regex(/^[a-z0-9][a-z0-9_.@+-]{1,119}$/, 'Enter your username.');

export const name = z.string().trim().min(1).max(120);
export const note = z.string().trim().max(500);
export const propertyFields = z.object({
  name,
  address: note,
  dueDay: z.number().int().min(1).max(31).nullable().optional(),
  payableFrom: z.string().trim().max(120).optional(),
  paymentInstructions: note.optional(),
});
export const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, 'Enter your workspace code, for example orchard-properties-a1b2c3d4.');
export const permissions = z.array(z.enum(['billing', 'payments', 'invoices', 'deposits','ownerLedger'])).max(5).transform(values => [...new Set(values)]);
export const paging = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().trim().max(120).default(''),
});
export const billingMonth = value => value + '-01';
