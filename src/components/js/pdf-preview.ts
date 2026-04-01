import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
	PDF_EDITOR_ACTION_EVENT,
	PDF_EDITOR_DOCUMENT_UPDATED_EVENT,
	PDF_PAGE_ROTATION_CHANGED_EVENT,
	PDF_PREVIEW_RENDERED_EVENT,
	type PdfEditorActionDetail,
	type PdfEditorDocumentUpdatedDetail,
	type PdfPageRotationChangedDetail,
	type PdfPreviewPageRef
} from "@components/js/pdf-editor-events";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

type PdfEditorDocumentUpdatedEvent = CustomEvent<PdfEditorDocumentUpdatedDetail>;
type PdfPageRotationChangedEvent = CustomEvent<PdfPageRotationChangedDetail>;
type RenderTask = () => Promise<void>;

type PreviewState = {
	pdf: pdfjsLib.PDFDocumentProxy | null;
	pageRotations: number[];
	canvases: HTMLCanvasElement[];
	renderQueue: Promise<void>[];
};

const THUMBNAIL_SCALE = 0.31;
const MAX_CONCURRENT_RENDERS = 4;
const ROTATE_ICON_SVG = `
	<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
		<path
			d="M15.55 5.55A7 7 0 1 0 19 11h-2a5 5 0 1 1-1.46-3.54L13 10h7V3z"
			fill="currentColor"
		/>
	</svg>
`;

const previewState: PreviewState = {
	pdf: null,
	pageRotations: [],
	canvases: [],
	renderQueue: []
};

function getPreviewContainer() {
	return document.getElementById("pdf-preview");
}

function clearPreview() {
	const container = getPreviewContainer();
	if (container) container.innerHTML = "";
	previewState.pdf = null;
	previewState.pageRotations = [];
	previewState.canvases = [];
	previewState.renderQueue = [];
}

function dispatchPreviewRendered(pages: PdfPreviewPageRef[]) {
	window.dispatchEvent(
		new CustomEvent(PDF_PREVIEW_RENDERED_EVENT, {
			detail: { pages }
		})
	);
}

function createPageCard(container: HTMLElement, pageIndex: number) {
	const card = document.createElement("article");
	card.className = "pdf-page-card";
	card.dataset.pageIndex = String(pageIndex);
	card.style.display = "flex";
	card.style.flexDirection = "column";
	card.style.gap = "6px";

	const actions = document.createElement("div");
	actions.className = "pdf-page-actions";
	actions.style.display = "flex";
	actions.style.justifyContent = "space-between";
	actions.style.alignItems = "center";

	const rotateButton = document.createElement("button");
	rotateButton.type = "button";
	rotateButton.className = "pdf-page-action";
	rotateButton.innerHTML = ROTATE_ICON_SVG;
	rotateButton.setAttribute("aria-label", "Rotar pagina");
	rotateButton.title = "Rotar pagina";
	rotateButton.style.display = "inline-flex";
	rotateButton.style.alignItems = "center";
	rotateButton.style.justifyContent = "center";
	rotateButton.style.width = "28px";
	rotateButton.style.height = "28px";
	rotateButton.style.padding = "0";
	rotateButton.style.cursor = "pointer";
	rotateButton.addEventListener("click", () => {
		const detail: PdfEditorActionDetail = { action: "rotate-page", pageIndex };
		window.dispatchEvent(new CustomEvent(PDF_EDITOR_ACTION_EVENT, { detail }));
	});

	const pageLabel = document.createElement("span");
	pageLabel.textContent = `Pagina ${pageIndex + 1}`;
	pageLabel.style.fontSize = "12px";
	pageLabel.style.fontWeight = "700";
	pageLabel.style.color = "var(--color-text)";

	actions.appendChild(pageLabel);
	actions.appendChild(rotateButton);

	const canvas = document.createElement("canvas");
	canvas.classList.add("pdf-page-img");
	canvas.style.width = "100%";
	canvas.style.height = "auto";
	canvas.style.display = "block";

	card.appendChild(actions);
	card.appendChild(canvas);
	container.appendChild(card);
	previewState.canvases[pageIndex] = canvas;

	return canvas;
}

async function runRenderPool(tasks: RenderTask[], concurrency: number) {
	let cursor = 0;
	const workers = Array.from(
		{ length: Math.max(1, Math.min(concurrency, tasks.length)) },
		async () => {
			while (cursor < tasks.length) {
				const taskIndex = cursor;
				cursor += 1;
				await tasks[taskIndex]();
			}
		}
	);
	await Promise.all(workers);
}

async function renderPage(
	pdf: pdfjsLib.PDFDocumentProxy,
	canvas: HTMLCanvasElement,
	pageIndex: number,
	pageRotations: number[]
) {
	const pageNumber = pageIndex + 1;
	let page: pdfjsLib.PDFPageProxy;
	try {
		page = await pdf.getPage(pageNumber);
	} catch (err) {
		const error = err as Error;
		console.error("Error en getPage", error?.stack ?? error);
		return;
	}

	const baseRotation = Number.isFinite(page.rotate) ? page.rotate : 0;
	const extraRotation = pageRotations[pageIndex] ?? 0;
	const rotation = (baseRotation + extraRotation) % 360;
	const viewport = page.getViewport({
		scale: THUMBNAIL_SCALE,
		rotation
	});
	const outputScale = Math.min(window.devicePixelRatio || 1, 1.5);
	const ctx = canvas.getContext("2d");
	if (!ctx) return;

	canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
	canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
	ctx.clearRect(0, 0, canvas.width, canvas.height);

	const transform =
		outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;

	try {
		await page.render({ canvas, canvasContext: ctx, viewport, transform }).promise;
	} catch (err) {
		const error = err as Error;
		console.error("Error en render", error?.stack ?? error);
	}
}

function queueRenderPage(
	pdf: pdfjsLib.PDFDocumentProxy,
	canvas: HTMLCanvasElement,
	pageIndex: number
) {
	const previousJob = previewState.renderQueue[pageIndex] ?? Promise.resolve();
	const nextJob = previousJob
		.catch(() => undefined)
		.then(() => renderPage(pdf, canvas, pageIndex, previewState.pageRotations));

	previewState.renderQueue[pageIndex] = nextJob;
	return nextJob;
}

async function renderPdfBytes(
	pdfBytes: Uint8Array,
	container: HTMLElement,
	pageRotations: number[]
) {
	let pdf: pdfjsLib.PDFDocumentProxy;
	const renderBytes = new Uint8Array(pdfBytes.byteLength);
	renderBytes.set(pdfBytes);

	try {
		pdf = await pdfjsLib
			.getDocument({
				data: renderBytes,
				disableFontFace: true,
				useSystemFonts: false
			})
			.promise;
	} catch (err) {
		const error = err as Error;
		console.error("Error en getDocument", error?.stack ?? error);
		dispatchPreviewRendered([]);
		return;
	}

	previewState.pdf = pdf;
	previewState.pageRotations = [...pageRotations];
	previewState.canvases = [];
	previewState.renderQueue = [];

	const pageRefs: PdfPreviewPageRef[] = [];
	const tasks: RenderTask[] = [];

	for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
		const pageIndex = pageRefs.length;
		const canvas = createPageCard(container, pageIndex);
		const ref: PdfPreviewPageRef = {
			fileIndex: 0,
			pageNumber: pageNum,
			renderIndex: pageIndex
		};
		pageRefs.push(ref);

		tasks.push(async () => {
			await queueRenderPage(pdf, canvas, pageIndex);
		});
	}

	await runRenderPool(tasks, MAX_CONCURRENT_RENDERS);
	dispatchPreviewRendered(pageRefs);
}

export function initPdfPreview() {
	window.addEventListener(PDF_EDITOR_DOCUMENT_UPDATED_EVENT, (event) => {
		const customEvent = event as PdfEditorDocumentUpdatedEvent;
		const pdfBytes = customEvent.detail?.pdfBytes ?? null;
		const pageRotations = customEvent.detail?.pageRotations ?? [];
		const container = getPreviewContainer();
		if (!container) return;

		clearPreview();
		if (!pdfBytes) {
			dispatchPreviewRendered([]);
			return;
		}

		void renderPdfBytes(pdfBytes, container, pageRotations);
	});

	window.addEventListener(PDF_PAGE_ROTATION_CHANGED_EVENT, (event) => {
		const customEvent = event as PdfPageRotationChangedEvent;
		const pageIndex = customEvent.detail?.pageIndex;
		const rotation = customEvent.detail?.rotation;
		const pdf = previewState.pdf;
		if (!pdf) return;
		if (typeof pageIndex !== "number" || typeof rotation !== "number") return;

		const canvas = previewState.canvases[pageIndex];
		if (!canvas) return;

		previewState.pageRotations[pageIndex] = rotation;
		void queueRenderPage(pdf, canvas, pageIndex);
	});
}

initPdfPreview();
