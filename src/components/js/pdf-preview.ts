import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

type PdfFilesChangedEvent = CustomEvent<{ files: File[] }>;
type RenderTask = () => Promise<void>;

const THUMBNAIL_SCALE = 0.31;
const MAX_CONCURRENT_RENDERS = 4;

function isPdf(file: File) {
	return (
		file.type === "application/pdf" ||
		file.type.toLowerCase().includes("pdf") ||
		file.name.toLowerCase().endsWith(".pdf")
	);
}

function getPreviewContainer() {
	return document.getElementById("pdf-preview");
}

function clearPreview() {
	const container = getPreviewContainer();
	if (container) container.innerHTML = "";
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

async function renderSinglePdf(file: File, container: HTMLElement, pdfIndex: number) {
	if (!isPdf(file)) return;

	let pdf: pdfjsLib.PDFDocumentProxy;
	let arrayBuffer: ArrayBuffer;
	try {
		arrayBuffer = await file.arrayBuffer();
	} catch (err) {
		const error = err as Error;
		console.error("Error leyendo archivo PDF", error?.stack ?? error);
		return;
	}

	try {
		pdf = await pdfjsLib
			.getDocument({
				data: arrayBuffer,
				disableFontFace: true,
				useSystemFonts: false
			})
			.promise;
	} catch (err) {
		const error = err as Error;
		console.error("Error en getDocument", error?.stack ?? error);
		return;
	}

	const tasks: RenderTask[] = [];
	for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
		tasks.push(async () => {
			let page: pdfjsLib.PDFPageProxy;
			try {
				page = await pdf.getPage(pageNum);
			} catch (err) {
				const error = err as Error;
				console.error("Error en getPage", error?.stack ?? error);
				return;
			}

			const viewport = page.getViewport({ scale: THUMBNAIL_SCALE });
			const outputScale = Math.min(window.devicePixelRatio || 1, 1.5);

			const canvas = document.createElement("canvas");
			const ctx = canvas.getContext("2d");
			if (!ctx) return;

			canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
			canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
			canvas.style.width = `${Math.max(1, Math.floor(viewport.width))}px`;
			canvas.style.height = `${Math.max(1, Math.floor(viewport.height))}px`;
			canvas.classList.add("pdf-page-img");
			container.appendChild(canvas);

			const transform =
				outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;

			try {
				await page.render({ canvasContext: ctx, viewport, transform }).promise;
				console.log(`Render completado para PDF ${pdfIndex} página ${pageNum}`);
			} catch (err) {
				const error = err as Error;
				console.error("Error en render", error?.stack ?? error);
				canvas.remove();
			}
		});
	}

	await runRenderPool(tasks, MAX_CONCURRENT_RENDERS);
}

export async function renderPDFPreviews(files: File[]) {
	const container = getPreviewContainer();
	if (!container) return;

	clearPreview();

	for (let index = 0; index < files.length; index += 1) {
		const file = files[index];
		await renderSinglePdf(file, container, index);
	}
}

export function initPdfPreview() {
	window.addEventListener("pdf-files-changed", (event) => {
		const customEvent = event as PdfFilesChangedEvent;
		const files = customEvent.detail?.files ?? [];
		if (files.length === 0) {
			clearPreview();
			return;
		}
		void renderPDFPreviews(files);
	});
}

initPdfPreview();
