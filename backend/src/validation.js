import { z } from 'zod';

export const uuid = z.uuid();
export const month = z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/, 'Use a month between 2000 and 2099.');
export const date = z.iso.date().refine(value => value.startsWith('20'), 'Enter a date between 2000 and 2099.');
export const cents = z.number().int().min(0).max(9999999999);
export const password = z.string().min(12).max(128);
export const login = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.@+-]{1,119}$/, 'Use a valid username or email.');
export const name = z.string().trim().min(1).max(120);
export const note = z.string().trim().max(500);
export const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/);
export const permissions = z.array(z.enum(['billing', 'payments', 'invoices'])).max(3).transform(values => [...new Set(values)]);
export const paging = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().trim().max(120).default(''),
});
export const billingMonth = value => value + '-01';
