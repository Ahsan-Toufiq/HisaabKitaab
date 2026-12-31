import {drawInvoice} from './invoice-layout.js';
export {invoiceAmounts} from './invoice-layout.js';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const font = fileURLToPath(new URL('../assets/NotoSans.ttf', import.meta.url));
const serif = fileURLToPath(new URL('../assets/Newsreader-Medium.ttf', import.meta.url));
export const renderInvoice = data => drawInvoice(data, {PDFDocument,font,serif,concatenate:Buffer.concat});
