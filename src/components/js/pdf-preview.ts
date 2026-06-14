import {
	PDF_EDITOR_ACTION_EVENT,
	PDF_EDITOR_DOCUMENT_UPDATED_EVENT,
	PDF_PAGE_DELETED_EVENT,
	PDF_PAGES_REORDERED_EVENT,
	PDF_PAGE_ROTATION_CHANGED_EVENT,
	PDF_PREVIEW_RENDERED_EVENT,
	type PdfEditorActionDetail,
	type PdfEditorDocumentUpdatedDetail,
	type PdfPageDeletedDetail,
	type PdfPagesReorderedDetail,
	type PdfPageRotationChangedDetail,
	type PdfPreviewPageRef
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

type PdfEditorDocumentUpdatedEvent = CustomEvent<PdfEditorDocumentUpdatedDetail>;
type PdfPageDeletedEvent = CustomEvent<PdfPageDeletedDetail>;
type PdfPagesReorderedEvent = CustomEvent<PdfPagesReorderedDetail>;
type PdfPageRotationChangedEvent = CustomEvent<PdfPageRotationChangedDetail>;
type RenderTask = () => Promise<void>;

type PreviewState = {
	pdf: import("pdfjs-dist").PDFDocumentProxy | null;
	pageRotations: number[];
	canvases: HTMLCanvasElement[];
	renderQueue: Promise<void>[];
	isSyncingDocument: boolean;
};

const THUMBNAIL_SCALE = 0.55;
const MAX_THUMBNAIL_PIXEL_RATIO = 2;
const MAX_CONCURRENT_RENDERS = 4;
const AUTO_SCROLL_EDGE_SIZE = 140;
const AUTO_SCROLL_MAX_STEP = 30;
const ROTATE_ICON_SVG = `
	<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
		<path
			d="M15.55 5.55A7 7 0 1 0 19 11h-2a5 5 0 1 1-1.46-3.54L13 10h7V3z"
			fill="currentColor"
		/>
	</svg>
`;
const DELETE_ICON_SVG = `
	<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
		<path
			d="M9 3h6l1 2h4v2H4V5h4l1-2zm-2 6h2v8H7V9zm4 0h2v8h-2V9zm4 0h2v8h-2V9zM6 21a2 2 0 0 1-2-2V8h16v11a2 2 0 0 1-2 2H6z"
			fill="currentColor"
		/>
	</svg>
`;

const previewState: PreviewState = {
	pdf: null,
	pageRotations: [],
	canvases: [],
	renderQueue: [],
	isSyncingDocument: false
};
let draggedPageIndex: number | null = null;
let autoScrollFrameId: number | null = null;
let dragPointerClientY: number | null = null;

function getPreviewContainer() {
	return document.getElementById("pdf-preview");
}

function clonePdfBytes(pdfBytes: Uint8Array) {
	const clone = new Uint8Array(pdfBytes.byteLength);
	clone.set(pdfBytes);
	return clone;
}

function clearPreview() {
	const container = getPreviewContainer();
	if (container) container.innerHTML = "";
	previewState.pdf = null;
	previewState.pageRotations = [];
	previewState.canvases = [];
	previewState.renderQueue = [];
	previewState.isSyncingDocument = false;
}

function setPreviewSyncState(isSyncing: boolean) {
	const container = getPreviewContainer();
	if (!container) return;

	previewState.isSyncingDocument = isSyncing;
	container.classList.toggle("is-syncing-preview", isSyncing);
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
	card.draggable = true;
	card.style.height = "auto";
	card.style.padding = "5px";

	const actions = document.createElement("div");
	actions.className = "pdf-page-actions";
	actions.style.display = "flex";
	actions.style.justifyContent = "space-between";
	actions.style.alignItems = "center";

	const rotateButton = document.createElement("button");
	rotateButton.type = "button";
	rotateButton.className = "pdf-page-action";
	rotateButton.dataset.pageAction = "rotate-page";
	rotateButton.dataset.pageIndex = String(pageIndex);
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

	const deleteButton = document.createElement("button");
	deleteButton.type = "button";
	deleteButton.className = "pdf-page-action";
	deleteButton.dataset.pageAction = "delete-page";
	deleteButton.dataset.pageIndex = String(pageIndex);
	deleteButton.innerHTML = DELETE_ICON_SVG;
	deleteButton.setAttribute("aria-label", "Eliminar pagina");
	deleteButton.title = "Eliminar pagina";
	deleteButton.style.display = "inline-flex";
	deleteButton.style.alignItems = "center";
	deleteButton.style.justifyContent = "center";
	deleteButton.style.width = "28px";
	deleteButton.style.height = "28px";
	deleteButton.style.padding = "0";
	deleteButton.style.cursor = "pointer";

	const pageLabel = document.createElement("span");
	pageLabel.className = "pdf-page-label";
	pageLabel.textContent = `Pagina ${pageIndex + 1}`;
	pageLabel.style.fontSize = "12px";
	pageLabel.style.fontWeight = "700";
	pageLabel.style.color = "var(--color-text)";

	const actionButtons = document.createElement("div");
	actionButtons.style.display = "flex";
	actionButtons.style.alignItems = "center";
	actionButtons.style.gap = "4px";

	actions.appendChild(pageLabel);
	actionButtons.appendChild(rotateButton);
	actionButtons.appendChild(deleteButton);
	actions.appendChild(actionButtons);

	const canvas = document.createElement("canvas");
	canvas.classList.add("pdf-page-img", "shadow-brutal");
	canvas.style.width = "95%";
	canvas.style.height = "auto";
	canvas.style.display = "block";

	card.appendChild(actions);
	card.appendChild(canvas);
	container.appendChild(card);
	previewState.canvases[pageIndex] = canvas;

	return canvas;
}

function updateCardIndexes(container: HTMLElement) {
	const cards = Array.from(container.querySelectorAll<HTMLElement>(".pdf-page-card"));
	cards.forEach((card, index) => {
		card.dataset.pageIndex = String(index);

		const label = card.querySelector<HTMLElement>(".pdf-page-label");
		if (label) {
			label.textContent = `Pagina ${index + 1}`;
		}

		const buttons = card.querySelectorAll<HTMLElement>("[data-page-action]");
		buttons.forEach((button) => {
			button.dataset.pageIndex = String(index);
		});
	});
}

function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number) {
	const nextItems = [...items];
	const [movedItem] = nextItems.splice(fromIndex, 1);
	nextItems.splice(toIndex, 0, movedItem);
	return nextItems;
}

function getAutoScrollStep(clientY: number) {
	if (clientY < AUTO_SCROLL_EDGE_SIZE) {
		const distanceToTop = Math.max(0, clientY);
		const intensity = (AUTO_SCROLL_EDGE_SIZE - distanceToTop) / AUTO_SCROLL_EDGE_SIZE;
		return -Math.max(4, Math.round(AUTO_SCROLL_MAX_STEP * intensity));
	}

	const distanceToBottom = window.innerHeight - clientY;
	if (distanceToBottom < AUTO_SCROLL_EDGE_SIZE) {
		const intensity =
			(AUTO_SCROLL_EDGE_SIZE - Math.max(0, distanceToBottom)) / AUTO_SCROLL_EDGE_SIZE;
		return Math.max(4, Math.round(AUTO_SCROLL_MAX_STEP * intensity));
	}

	return 0;
}

function stopAutoScroll() {
	if (autoScrollFrameId !== null) {
		window.cancelAnimationFrame(autoScrollFrameId);
		autoScrollFrameId = null;
	}
	dragPointerClientY = null;
}

function runAutoScroll() {
	if (dragPointerClientY === null) {
		autoScrollFrameId = null;
		return;
	}

	const step = getAutoScrollStep(dragPointerClientY);
	if (step !== 0) {
		window.scrollBy({ top: step, left: 0, behavior: "auto" });
	}

	autoScrollFrameId = window.requestAnimationFrame(runAutoScroll);
}

function startAutoScroll(clientY: number) {
	dragPointerClientY = clientY;
	if (autoScrollFrameId !== null) return;
	autoScrollFrameId = window.requestAnimationFrame(runAutoScroll);
}

async function loadPreviewPdf(pdfBytes: Uint8Array) {
	const pdfjsLib = await getPdfjsLib();
	return pdfjsLib
		.getDocument({
			data: clonePdfBytes(pdfBytes),
			disableFontFace: true,
			useSystemFonts: false
		})
		.promise;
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
	pdf: import("pdfjs-dist").PDFDocumentProxy,
	canvas: HTMLCanvasElement,
	pageIndex: number,
	pageRotations: number[]
) {
	const pageNumber = pageIndex + 1;
	let page: import("pdfjs-dist").PDFPageProxy;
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
	const outputScale = Math.min(
		window.devicePixelRatio || 1,
		MAX_THUMBNAIL_PIXEL_RATIO
	);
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
	pdf: import("pdfjs-dist").PDFDocumentProxy,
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
	let pdf: import("pdfjs-dist").PDFDocumentProxy;

	try {
		pdf = await loadPreviewPdf(pdfBytes);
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
	setPreviewSyncState(false);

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
	const container = getPreviewContainer();

	container?.addEventListener("click", (event) => {
		if (previewState.isSyncingDocument) return;

		const target = event.target as HTMLElement;
		const button = target.closest<HTMLElement>("[data-page-action]");
		if (!button) return;

		const pageAction = button.dataset.pageAction;
		const pageIndex = Number(button.dataset.pageIndex);
		if (!pageAction || Number.isNaN(pageIndex)) return;

		const detail: PdfEditorActionDetail = {
			action: pageAction as PdfEditorActionDetail["action"],
			pageIndex
		};
		window.dispatchEvent(new CustomEvent(PDF_EDITOR_ACTION_EVENT, { detail }));
	});

	container?.addEventListener("dragstart", (event) => {
		if (previewState.isSyncingDocument) {
			event.preventDefault();
			return;
		}

		const target = event.target as HTMLElement;
		const card = target.closest<HTMLElement>(".pdf-page-card");
		if (!card) return;

		draggedPageIndex = Number(card.dataset.pageIndex);
		card.classList.add("is-dragging");
		event.dataTransfer?.setData("text/plain", String(draggedPageIndex));
		event.dataTransfer?.setDragImage(card, 20, 20);
		startAutoScroll(event.clientY);
	});

	container?.addEventListener(
		"wheel",
		(event) => {
			if (draggedPageIndex === null) return;
			event.preventDefault();
			window.scrollBy({
				top: event.deltaY,
				left: 0,
				behavior: "auto"
			});
		},
		{ passive: false }
	);

	window.addEventListener(
		"wheel",
		(event) => {
			if (draggedPageIndex === null) return;
			event.preventDefault();
			window.scrollBy({
				top: event.deltaY,
				left: 0,
				behavior: "auto"
			});
		},
		{ passive: false, capture: true }
	);

	container?.addEventListener("dragover", (event) => {
		const target = event.target as HTMLElement;
		const card = target.closest<HTMLElement>(".pdf-page-card");
		if (!card) return;

		event.preventDefault();
		startAutoScroll(event.clientY);
		card.classList.add("is-drag-over");
	});

	container?.addEventListener("dragleave", (event) => {
		const target = event.target as HTMLElement;
		const card = target.closest<HTMLElement>(".pdf-page-card");
		card?.classList.remove("is-drag-over");
	});

	container?.addEventListener("dragend", () => {
		draggedPageIndex = null;
		stopAutoScroll();
		container
			?.querySelectorAll<HTMLElement>(".pdf-page-card")
			.forEach((card) => card.classList.remove("is-dragging", "is-drag-over"));
	});

	container?.addEventListener("drop", (event) => {
		const target = event.target as HTMLElement;
		const card = target.closest<HTMLElement>(".pdf-page-card");
		if (!card || draggedPageIndex === null) return;

		event.preventDefault();
		card.classList.remove("is-drag-over");

		const toIndex = Number(card.dataset.pageIndex);
		if (Number.isNaN(toIndex) || toIndex === draggedPageIndex) return;

		const detail: PdfEditorActionDetail = {
			action: "reorder-pages",
			pageIndex: draggedPageIndex,
			toIndex
		};
		stopAutoScroll();
		window.dispatchEvent(new CustomEvent(PDF_EDITOR_ACTION_EVENT, { detail }));
	});

	window.addEventListener(PDF_EDITOR_DOCUMENT_UPDATED_EVENT, (event) => {
		const customEvent = event as PdfEditorDocumentUpdatedEvent;
		const pdfBytes = customEvent.detail?.pdfBytes ?? null;
		const pageRotations = customEvent.detail?.pageRotations ?? [];
		if (!container) return;

		clearPreview();
		if (!pdfBytes) {
			dispatchPreviewRendered([]);
			return;
		}

		void renderPdfBytes(pdfBytes, container, pageRotations);
	});

	window.addEventListener(PDF_PAGE_DELETED_EVENT, (event) => {
		const customEvent = event as PdfPageDeletedEvent;
		const pageIndex = customEvent.detail?.pageIndex;
		const pdfBytes = customEvent.detail?.pdfBytes ?? null;
		const pageRotations = customEvent.detail?.pageRotations ?? [];
		if (!container) return;
		if (typeof pageIndex !== "number") return;

		const cards = container.querySelectorAll<HTMLElement>(".pdf-page-card");
		const card = cards[pageIndex];
		card?.remove();

		previewState.canvases.splice(pageIndex, 1);
		previewState.renderQueue.splice(pageIndex, 1);
		previewState.pageRotations = [...pageRotations];
		updateCardIndexes(container);
		dispatchPreviewRendered(
			previewState.canvases.map((_, index) => ({
				fileIndex: 0,
				pageNumber: index + 1,
				renderIndex: index
			}))
		);

		if (!pdfBytes) {
			previewState.pdf = null;
			return;
		}

		setPreviewSyncState(true);
		void loadPreviewPdf(pdfBytes)
			.then((pdf) => {
				previewState.pdf = pdf;
				setPreviewSyncState(false);
			})
			.catch((err) => {
				const error = err as Error;
				console.error("Error actualizando el preview tras eliminar pagina", error?.stack ?? error);
				setPreviewSyncState(false);
			});
	});

	window.addEventListener(PDF_PAGES_REORDERED_EVENT, (event) => {
		const customEvent = event as PdfPagesReorderedEvent;
		const fromIndex = customEvent.detail?.fromIndex;
		const toIndex = customEvent.detail?.toIndex;
		const pdfBytes = customEvent.detail?.pdfBytes ?? null;
		const pageRotations = customEvent.detail?.pageRotations ?? [];
		if (!container) return;
		if (typeof fromIndex !== "number" || typeof toIndex !== "number") return;
		if (fromIndex === toIndex) return;

		const cards = Array.from(container.querySelectorAll<HTMLElement>(".pdf-page-card"));
		const movedCard = cards[fromIndex];
		const targetCard = cards[toIndex];
		if (!movedCard || !targetCard) return;

		if (fromIndex < toIndex) {
			targetCard.insertAdjacentElement("afterend", movedCard);
		} else {
			targetCard.insertAdjacentElement("beforebegin", movedCard);
		}

		previewState.canvases = moveArrayItem(previewState.canvases, fromIndex, toIndex);
		previewState.renderQueue = moveArrayItem(previewState.renderQueue, fromIndex, toIndex);
		previewState.pageRotations = [...pageRotations];
		updateCardIndexes(container);
		dispatchPreviewRendered(
			previewState.canvases.map((_, index) => ({
				fileIndex: 0,
				pageNumber: index + 1,
				renderIndex: index
			}))
		);

		container
			.querySelectorAll<HTMLElement>(".pdf-page-card")
			.forEach((card) => card.classList.remove("is-dragging", "is-drag-over"));
		draggedPageIndex = null;
		stopAutoScroll();

		if (!pdfBytes) {
			previewState.pdf = null;
			return;
		}

		setPreviewSyncState(true);
		void loadPreviewPdf(pdfBytes)
			.then((pdf) => {
				previewState.pdf = pdf;
				setPreviewSyncState(false);
			})
			.catch((err) => {
				const error = err as Error;
				console.error("Error actualizando el preview tras reordenar paginas", error?.stack ?? error);
				setPreviewSyncState(false);
			});
	});

	window.addEventListener(PDF_PAGE_ROTATION_CHANGED_EVENT, (event) => {
		const customEvent = event as PdfPageRotationChangedEvent;
		const pageIndex = customEvent.detail?.pageIndex;
		const rotation = customEvent.detail?.rotation;
		const pdf = previewState.pdf;
		if (!pdf || previewState.isSyncingDocument) return;
		if (typeof pageIndex !== "number" || typeof rotation !== "number") return;

		const canvas = previewState.canvases[pageIndex];
		if (!canvas) return;

		previewState.pageRotations[pageIndex] = rotation;
		void queueRenderPage(pdf, canvas, pageIndex);
	});
}
