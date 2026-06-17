import {
	PDF_EDITOR_ACTION_EVENT,
	PDF_EDITOR_BUSY_EVENT,
	PDF_EDITOR_DOCUMENT_UPDATED_EVENT,
	PDF_FILES_CHANGED_EVENT,
	PDF_PAGE_DELETED_EVENT,
	PDF_PAGES_REORDERED_EVENT,
	PDF_PAGE_ROTATION_CHANGED_EVENT,
	PDF_PREVIEW_RENDERED_EVENT,
	type PdfEditorActionDetail,
	type PdfEditorBusyDetail,
	type PdfEditorDocumentUpdatedDetail,
	type PdfFilesChangedDetail,
	type PdfPageDeletedDetail,
	type PdfPagesReorderedDetail,
	type PdfPageRotationChangedDetail,
	type PdfPreviewPageRef,
	type SidebarPdfAction
} from "@components/js/pdf-editor-events";

let _pdfjsLib: typeof import("pdfjs-dist") | null = null;

async function getPdfjsLib() {
	if (_pdfjsLib) return _pdfjsLib;
	const lib = await import("pdfjs-dist");
	lib.GlobalWorkerOptions.workerSrc = new URL(
		"pdfjs-dist/build/pdf.worker.min.mjs",
		import.meta.url
	).href;
	_pdfjsLib = lib;
	return lib;
}

let _pdfLib: typeof import("pdf-lib") | null = null;

async function getPdfLib() {
	if (_pdfLib) return _pdfLib;
	_pdfLib = await import("pdf-lib");
	return _pdfLib;
}

type PdfFilesChangedEvent = CustomEvent<PdfFilesChangedDetail>;
type PdfEditorActionEvent = CustomEvent<PdfEditorActionDetail>;
type PdfPreviewRenderedEvent = CustomEvent<{ pages: PdfPreviewPageRef[] }>;

const COMPRESSION_RENDER_SCALE = 1.5;
const COMPRESSION_IMAGE_QUALITY = 0.87;

type EditorState = {
	files: File[];
	workingPdfBytes: Uint8Array | null;
	previewPages: PdfPreviewPageRef[];
	pageRotations: number[];
	isBusy: boolean;
};

const state: EditorState = {
	files: [],
	workingPdfBytes: null,
	previewPages: [],
	pageRotations: [],
	isBusy: false
};

function setFiles(files: File[]) {
	state.files = [...files];
}

function setPreviewPages(pages: PdfPreviewPageRef[]) {
	state.previewPages = [...pages];
}

function setWorkingPdf(pdfBytes: Uint8Array | null) {
	if (!pdfBytes) {
		state.workingPdfBytes = null;
		return;
	}
	const stableBytes = new Uint8Array(pdfBytes.byteLength);
	stableBytes.set(pdfBytes);
	state.workingPdfBytes = stableBytes;
}

function dispatchDocumentUpdated(pdfBytes: Uint8Array | null, pageRotations: number[]) {
	const eventBytes = pdfBytes
		? (() => {
			const clone = new Uint8Array(pdfBytes.byteLength);
			clone.set(pdfBytes);
			return clone;
		})()
		: null;

	window.dispatchEvent(
		new CustomEvent<PdfEditorDocumentUpdatedDetail>(PDF_EDITOR_DOCUMENT_UPDATED_EVENT, {
			detail: { pdfBytes: eventBytes, pageRotations: [...pageRotations] }
		})
	);
}

function dispatchBusyState(isBusy: boolean, label = "") {
	window.dispatchEvent(
		new CustomEvent<PdfEditorBusyDetail>(PDF_EDITOR_BUSY_EVENT, {
			detail: { isBusy, label }
		})
	);
}

function dispatchPageRotationChanged(pageIndex: number, rotation: number) {
	window.dispatchEvent(
		new CustomEvent<PdfPageRotationChangedDetail>(PDF_PAGE_ROTATION_CHANGED_EVENT, {
			detail: { pageIndex, rotation }
		})
	);
}

function dispatchPageDeleted(
	pageIndex: number,
	pdfBytes: Uint8Array | null,
	pageRotations: number[]
) {
	const eventBytes = pdfBytes
		? (() => {
			const clone = new Uint8Array(pdfBytes.byteLength);
			clone.set(pdfBytes);
			return clone;
		})()
		: null;

	window.dispatchEvent(
		new CustomEvent<PdfPageDeletedDetail>(PDF_PAGE_DELETED_EVENT, {
			detail: { pageIndex, pdfBytes: eventBytes, pageRotations: [...pageRotations] }
		})
	);
}

function dispatchPagesReordered(
	fromIndex: number,
	toIndex: number,
	pdfBytes: Uint8Array | null,
	pageRotations: number[]
) {
	const eventBytes = pdfBytes
		? (() => {
			const clone = new Uint8Array(pdfBytes.byteLength);
			clone.set(pdfBytes);
			return clone;
		})()
		: null;

	window.dispatchEvent(
		new CustomEvent<PdfPagesReorderedDetail>(PDF_PAGES_REORDERED_EVENT, {
			detail: {
				fromIndex,
				toIndex,
				pdfBytes: eventBytes,
				pageRotations: [...pageRotations]
			}
		})
	);
}

function notifyMissingFiles() {
	console.warn("No hay archivos PDF cargados para ejecutar esta accion.");
}

function notifyPendingAction(action: SidebarPdfAction) {
	console.info(`Accion pendiente de implementar: ${action}`);
}

function notifyMissingWatermarkText() {
	console.warn("Escribe un texto para la marca de agua antes de aplicarla.");
}

function downloadPdf(pdfBytes: Uint8Array, name: string) {
	const normalizedBytes = new Uint8Array(pdfBytes.byteLength);
	normalizedBytes.set(pdfBytes);
	const blob = new Blob([normalizedBytes], { type: "application/pdf" });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = name;
	anchor.rel = "noopener";
	anchor.style.display = "none";
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getOutputFileName(files: File[]) {
	if (files.length === 1) {
		const original = files[0].name.replace(/\.pdf$/i, "");
		return `${original}-output.pdf`;
	}
	return "document-output.pdf";
}

async function buildWorkingDocument(files: File[]) {
	if (files.length === 0) return new Uint8Array();

	const { PDFDocument } = await getPdfLib();
	const merged = await PDFDocument.create();
	for (const file of files) {
		const bytes = await file.arrayBuffer();
		const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
		const pageIndices = doc.getPageIndices();
		const copiedPages = await merged.copyPages(doc, pageIndices);
		copiedPages.forEach((page) => merged.addPage(page));
	}

	return merged.save();
}

async function runExclusive(
	task: () => Promise<void>,
	label = "Estamos procesando tu PDF..."
) {
	if (state.isBusy) return;
	state.isBusy = true;
	dispatchBusyState(true, label);
	try {
		await task();
	} finally {
		state.isBusy = false;
		dispatchBusyState(false);
	}
}

async function initializeWorkingDocument(files: File[]) {
	await runExclusive(async () => {
		if (files.length === 0) {
			setWorkingPdf(null);
			state.pageRotations = [];
			dispatchDocumentUpdated(null, state.pageRotations);
			return;
		}

		try {
			const { PDFDocument } = await getPdfLib();
			const mergedBytes = await buildWorkingDocument(files);
			const mergedDoc = await PDFDocument.load(mergedBytes, { ignoreEncryption: false });
			const totalPages = mergedDoc.getPageCount();
			setWorkingPdf(mergedBytes);
			state.pageRotations = Array.from({ length: totalPages }, () => 0);
			dispatchDocumentUpdated(mergedBytes, state.pageRotations);
		} catch (err) {
			const error = err as Error;
			console.error("No se pudo cargar el documento PDF", error?.stack ?? error);
			setWorkingPdf(null);
			state.pageRotations = [];
			dispatchDocumentUpdated(null, state.pageRotations);
		}
	}, "Estamos cargando tu PDF...");
}

async function rotatePage(pageIndex: number) {
	const currentBytes = state.workingPdfBytes;
	if (!currentBytes) {
		notifyMissingFiles();
		return;
	}
	if (pageIndex < 0 || pageIndex >= state.pageRotations.length) return;

	state.pageRotations[pageIndex] = (state.pageRotations[pageIndex] + 90) % 360;
	dispatchPageRotationChanged(pageIndex, state.pageRotations[pageIndex]);
}

async function deletePage(pageIndex: number) {
	const currentBytes = state.workingPdfBytes;
	if (!currentBytes) {
		notifyMissingFiles();
		return;
	}

	await runExclusive(async () => {
		const { PDFDocument } = await getPdfLib();
		const pdfDoc = await PDFDocument.load(currentBytes, { ignoreEncryption: false });
		const pageCount = pdfDoc.getPageCount();
		if (pageIndex < 0 || pageIndex >= pageCount) return;

		pdfDoc.removePage(pageIndex);
		state.pageRotations.splice(pageIndex, 1);

		if (pdfDoc.getPageCount() === 0) {
			setWorkingPdf(null);
			dispatchDocumentUpdated(null, state.pageRotations);
			return;
		}

		const updatedBytes = await pdfDoc.save();
		setWorkingPdf(updatedBytes);
		dispatchPageDeleted(pageIndex, updatedBytes, state.pageRotations);
	}, "Estamos eliminando la pagina...");
}

async function reorderPages(fromIndex: number, toIndex: number) {
	const currentBytes = state.workingPdfBytes;
	if (!currentBytes) {
		notifyMissingFiles();
		return;
	}

	await runExclusive(async () => {
		const { PDFDocument } = await getPdfLib();
		const sourceDoc = await PDFDocument.load(currentBytes, { ignoreEncryption: false });
		const pageCount = sourceDoc.getPageCount();
		if (fromIndex < 0 || toIndex < 0 || fromIndex >= pageCount || toIndex >= pageCount) {
			return;
		}
		if (fromIndex === toIndex) return;

		const order = sourceDoc.getPageIndices();
		const [movedIndex] = order.splice(fromIndex, 1);
		order.splice(toIndex, 0, movedIndex);

		const reorderedDoc = await (await getPdfLib()).PDFDocument.create();
		const reorderedPages = await reorderedDoc.copyPages(sourceDoc, order);
		reorderedPages.forEach((page) => reorderedDoc.addPage(page));

		const [movedRotation] = state.pageRotations.splice(fromIndex, 1);
		state.pageRotations.splice(toIndex, 0, movedRotation);

		const updatedBytes = await reorderedDoc.save();
		setWorkingPdf(updatedBytes);
		dispatchPagesReordered(fromIndex, toIndex, updatedBytes, state.pageRotations);
	}, "Estamos reordenando las paginas...");
}

async function buildOutputPdf(pdfBytes: Uint8Array, pageRotations: number[]) {
	const { PDFDocument, degrees } = await getPdfLib();
	const baseDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
	const pages = baseDoc.getPages();

	for (let index = 0; index < pages.length; index += 1) {
		const extraRotation = pageRotations[index] ?? 0;
		if (extraRotation === 0) continue;

		const page = pages[index];
		const currentAngle = page.getRotation().angle;
		page.setRotation(degrees((currentAngle + extraRotation) % 360));
	}

	return baseDoc.save();
}

async function applyWatermark(pdfBytes: Uint8Array, watermarkText: string) {
	const { PDFDocument, StandardFonts, degrees, rgb } = await getPdfLib();
	const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
	const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

	for (const page of pdfDoc.getPages()) {
		const { width, height } = page.getSize();
		const fontSize = Math.max(28, Math.min(width, height) * 0.085);
		const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
		const textHeight = font.heightAtSize(fontSize);

		page.drawText(watermarkText, {
			x: width / 2 - textWidth / 2,
			y: height / 2 - textHeight / 2,
			size: fontSize,
			font,
			color: rgb(0.45, 0.45, 0.45),
			opacity: 0.24,
			rotate: degrees(35)
		});
	}

	return pdfDoc.save();
}

async function applyPageNumbers(pdfBytes: Uint8Array) {
	const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
	const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
	const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
	const pages = pdfDoc.getPages();
	const totalPages = pages.length;

	for (let index = 0; index < totalPages; index += 1) {
		const page = pages[index];
		const { width, height } = page.getSize();
		const label = `${index + 1} / ${totalPages}`;
		const fontSize = Math.max(11, Math.min(width, height) * 0.022);
		const textWidth = font.widthOfTextAtSize(label, fontSize);
		const x = width / 2 - textWidth / 2;
		const y = Math.max(16, fontSize * 0.7);

		page.drawText(label, {
			x,
			y,
			size: fontSize,
			font,
			color: rgb(0.15, 0.15, 0.15),
			opacity: 0.92
		});
	}

	return pdfDoc.save();
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality: number) {
	const blob = await new Promise<Blob | null>((resolve) => {
		canvas.toBlob((result) => resolve(result), "image/jpeg", quality);
	});
	if (!blob) {
		throw new Error("No se pudo generar la imagen comprimida de una pagina.");
	}

	const buffer = await blob.arrayBuffer();
	return new Uint8Array(buffer);
}

// ── Único cambio: compressPdfBytes ──────────────────────────────
async function compressPdfBytes(pdfBytes: Uint8Array) {
	const pdfjsLib = await getPdfjsLib();
	const renderBytes = new Uint8Array(pdfBytes.byteLength);
	renderBytes.set(pdfBytes);

	const loadingTask = pdfjsLib.getDocument({
		data: renderBytes,
		disableFontFace: true,
		useSystemFonts: false
	});

	const sourcePdf = await loadingTask.promise;
	const { PDFDocument } = await getPdfLib();
	const compressedPdf = await PDFDocument.create();

	try {
		for (let pageNumber = 1; pageNumber <= sourcePdf.numPages; pageNumber += 1) {
			const sourcePage = await sourcePdf.getPage(pageNumber);
			const outputViewport = sourcePage.getViewport({ scale: 1 });
			const renderViewport = sourcePage.getViewport({ scale: COMPRESSION_RENDER_SCALE });
			const canvas = document.createElement("canvas");
			const context = canvas.getContext("2d");

			if (!context) {
				throw new Error("No se pudo inicializar el contexto de compresion.");
			}

			canvas.width = Math.max(1, Math.floor(renderViewport.width));
			canvas.height = Math.max(1, Math.floor(renderViewport.height));

			await sourcePage.render({
				canvas,
				canvasContext: context,
				viewport: renderViewport
			}).promise;

			const imageBytes = await canvasToJpegBytes(canvas, COMPRESSION_IMAGE_QUALITY);
			const image = await compressedPdf.embedJpg(imageBytes);
			const page = compressedPdf.addPage([outputViewport.width, outputViewport.height]);

			page.drawImage(image, {
				x: 0,
				y: 0,
				width: outputViewport.width,
				height: outputViewport.height
			});

			// 🧹 Liberar buffer del canvas de cada página
			canvas.width = 0;
			canvas.height = 0;
		}
	} finally {
		// 🧹 Destruir documento pdfjs y liberar workers e internos
		await sourcePdf.destroy();
	}

	return compressedPdf.save({ useObjectStreams: true });
}
// ────────────────────────────────────────────────────────────────

async function runSidebarAction(action: SidebarPdfAction) {
	const currentBytes = state.workingPdfBytes;
	if (!currentBytes) {
		notifyMissingFiles();
		return;
	}

	await runExclusive(async () => {
		if (action === "compress") {
			const normalizedBytes = await buildOutputPdf(currentBytes, state.pageRotations);
			const compressedBytes = await compressPdfBytes(normalizedBytes);
			setWorkingPdf(compressedBytes);
			state.pageRotations = Array.from(
				{ length: state.pageRotations.length },
				() => 0
			);
			dispatchDocumentUpdated(compressedBytes, state.pageRotations);
			return;
		}

		if (action === "page-numbers") {
			const normalizedBytes = await buildOutputPdf(currentBytes, state.pageRotations);
			const numberedBytes = await applyPageNumbers(normalizedBytes);
			setWorkingPdf(numberedBytes);
			state.pageRotations = Array.from(
				{ length: state.pageRotations.length },
				() => 0
			);
			dispatchDocumentUpdated(numberedBytes, state.pageRotations);
			return;
		}

		if (action === "save") {
			const outputBytes = await buildOutputPdf(currentBytes, state.pageRotations);
			const outputName = getOutputFileName(state.files);
			downloadPdf(outputBytes, outputName);
			return;
		}

		notifyPendingAction(action);
	}, {
		compress: "Estamos comprimiendo tu PDF. Esto puede tardar un poco...",
		"page-numbers": "Estamos agregando los numeros de pagina...",
		save: "Estamos preparando tu descarga..."
	}[action] ?? "Estamos procesando tu PDF...");
}

export function initPdfEditor() {
	window.addEventListener(PDF_FILES_CHANGED_EVENT, (event) => {
		const customEvent = event as PdfFilesChangedEvent;
		const files = customEvent.detail?.files ?? [];
		setFiles(files);
		void initializeWorkingDocument(files);
	});

	window.addEventListener(PDF_PREVIEW_RENDERED_EVENT, (event) => {
		const customEvent = event as PdfPreviewRenderedEvent;
		const pages = customEvent.detail?.pages ?? [];
		setPreviewPages(pages);
	});

	window.addEventListener(PDF_EDITOR_ACTION_EVENT, (event) => {
		const customEvent = event as PdfEditorActionEvent;
		const action = customEvent.detail?.action;
		const pageIndex = customEvent.detail?.pageIndex;
		const watermarkText = customEvent.detail?.watermarkText?.trim() ?? "";
		if (!action) return;

		if (action === "rotate-page" && typeof pageIndex === "number") {
			void rotatePage(pageIndex);
			return;
		}

		if (action === "delete-page" && typeof pageIndex === "number") {
			void deletePage(pageIndex);
			return;
		}

		if (
			action === "reorder-pages" &&
			typeof pageIndex === "number" &&
			typeof customEvent.detail?.toIndex === "number"
		) {
			void reorderPages(pageIndex, customEvent.detail.toIndex);
			return;
		}

		if (action === "compress") void runSidebarAction("compress");
		if (action === "watermark") {
			if (!watermarkText) {
				notifyMissingWatermarkText();
				return;
			}

			void runExclusive(async () => {
				const currentBytes = state.workingPdfBytes;
				if (!currentBytes) {
					notifyMissingFiles();
					return;
				}

				const normalizedBytes = await buildOutputPdf(currentBytes, state.pageRotations);
				const watermarkedBytes = await applyWatermark(normalizedBytes, watermarkText);
				setWorkingPdf(watermarkedBytes);
				state.pageRotations = Array.from(
					{ length: state.pageRotations.length },
					() => 0
				);
				dispatchDocumentUpdated(watermarkedBytes, state.pageRotations);
			}, "Estamos aplicando la marca de agua...");
			return;
		}
		if (action === "page-numbers") void runSidebarAction("page-numbers");
		if (action === "save") void runSidebarAction("save");
	});
}
