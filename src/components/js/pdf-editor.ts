import { PDFDocument, degrees } from "pdf-lib";
import {
	PDF_EDITOR_ACTION_EVENT,
	PDF_EDITOR_DOCUMENT_UPDATED_EVENT,
	PDF_FILES_CHANGED_EVENT,
	PDF_PAGE_DELETED_EVENT,
	PDF_PAGES_REORDERED_EVENT,
	PDF_PAGE_ROTATION_CHANGED_EVENT,
	PDF_PREVIEW_RENDERED_EVENT,
	type PdfEditorActionDetail,
	type PdfEditorDocumentUpdatedDetail,
	type PdfFilesChangedDetail,
	type PdfPageDeletedDetail,
	type PdfPagesReorderedDetail,
	type PdfPageRotationChangedDetail,
	type PdfPreviewPageRef,
	type SidebarPdfAction
} from "@components/js/pdf-editor-events";

type PdfFilesChangedEvent = CustomEvent<PdfFilesChangedDetail>;
type PdfEditorActionEvent = CustomEvent<PdfEditorActionDetail>;
type PdfPreviewRenderedEvent = CustomEvent<{ pages: PdfPreviewPageRef[] }>;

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
		return `${original}-editado.pdf`;
	}
	return "documento-editado.pdf";
}

async function buildWorkingDocument(files: File[]) {
	if (files.length === 0) return new Uint8Array();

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

async function runExclusive(task: () => Promise<void>) {
	if (state.isBusy) return;
	state.isBusy = true;
	try {
		await task();
	} finally {
		state.isBusy = false;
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
	});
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
	});
}

async function reorderPages(fromIndex: number, toIndex: number) {
	const currentBytes = state.workingPdfBytes;
	if (!currentBytes) {
		notifyMissingFiles();
		return;
	}

	await runExclusive(async () => {
		const sourceDoc = await PDFDocument.load(currentBytes, { ignoreEncryption: false });
		const pageCount = sourceDoc.getPageCount();
		if (fromIndex < 0 || toIndex < 0 || fromIndex >= pageCount || toIndex >= pageCount) {
			return;
		}
		if (fromIndex === toIndex) return;

		const order = sourceDoc.getPageIndices();
		const [movedIndex] = order.splice(fromIndex, 1);
		order.splice(toIndex, 0, movedIndex);

		const reorderedDoc = await PDFDocument.create();
		const reorderedPages = await reorderedDoc.copyPages(sourceDoc, order);
		reorderedPages.forEach((page) => reorderedDoc.addPage(page));

		const [movedRotation] = state.pageRotations.splice(fromIndex, 1);
		state.pageRotations.splice(toIndex, 0, movedRotation);

		const updatedBytes = await reorderedDoc.save();
		setWorkingPdf(updatedBytes);
		dispatchPagesReordered(fromIndex, toIndex, updatedBytes, state.pageRotations);
	});
}

async function buildOutputPdf(pdfBytes: Uint8Array, pageRotations: number[]) {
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

async function runSidebarAction(action: SidebarPdfAction) {
	const currentBytes = state.workingPdfBytes;
	if (!currentBytes) {
		notifyMissingFiles();
		return;
	}

	await runExclusive(async () => {
		if (action === "save") {
			const outputBytes = await buildOutputPdf(currentBytes, state.pageRotations);
			const outputName = getOutputFileName(state.files);
			downloadPdf(outputBytes, outputName);
			return;
		}

		notifyPendingAction(action);
	});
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
		if (action === "watermark") void runSidebarAction("watermark");
		if (action === "page-numbers") void runSidebarAction("page-numbers");
		if (action === "save") void runSidebarAction("save");
	});
}

initPdfEditor();
