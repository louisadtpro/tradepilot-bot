// Point d'entrée esbuild : expose pdf-lib (fusion des bordereaux) sous globalThis.VP.PDFLib
import { PDFDocument, PageSizes, StandardFonts, degrees } from "pdf-lib";
globalThis.VP = globalThis.VP || {};
globalThis.VP.PDFLib = { PDFDocument, PageSizes, StandardFonts, degrees };
