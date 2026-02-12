import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

type PdfFilesChangedEvent = CustomEvent<{ files: File[] }>;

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

async function renderSinglePdf(file: File, container: HTMLElement, pdfIndex: number) {
	if (!isPdf(file)) return;

	let pdf: pdfjsLib.PDFDocumentProxy | null = null;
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

	for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
		let page: pdfjsLib.PDFPageProxy | null = null;
		try {
			page = await pdf.getPage(pageNum);
		} catch (err) {
			const error = err as Error;
			console.error("Error en getPage", error?.stack ?? error);
			continue;
		}

		const scale = 1.0;
		const viewport = page.getViewport({ scale });
		const outputScale = window.devicePixelRatio || 1;

		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d");
		if (!ctx) continue;

		canvas.width = Math.floor(viewport.width * outputScale);
		canvas.height = Math.floor(viewport.height * outputScale);
		canvas.style.width = `${Math.floor(viewport.width)}px`;
		canvas.style.height = `${Math.floor(viewport.height)}px`;

		const transform =
			outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;

		try {
			await page.render({ canvasContext: ctx, viewport, transform }).promise;
			console.log(`Render completado para PDF ${pdfIndex} página ${pageNum}`);
		} catch (err) {
			const error = err as Error;
			console.error("Error en render", error?.stack ?? error);
			continue;
		}

		const img = new Image();
		const thumbnailUrl = canvas.toDataURL("image/png");
		if (!thumbnailUrl.startsWith("data:image/png;base64,iVBORw0KGgo")) {
			console.log("Canvas blanco detectado");
		}
		if (
			thumbnailUrl ===
			"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
		) {
			console.error("Canvas 1x1 transparente detectado");
		}

		img.src = thumbnailUrl;
		img.classList.add("pdf-page-img");
		container.appendChild(img);

		canvas.remove();
	}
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
