export const PDF_FILES_CHANGED_EVENT = "pdf-files-changed";
export const PDF_PREVIEW_RENDERED_EVENT = "pdf-preview-rendered";
export const PDF_EDITOR_ACTION_EVENT = "pdf-editor-action";
export const PDF_EDITOR_DOCUMENT_UPDATED_EVENT = "pdf-editor-document-updated";
export const PDF_PAGE_ROTATION_CHANGED_EVENT = "pdf-page-rotation-changed";
export const PDF_PAGE_DELETED_EVENT = "pdf-page-deleted";
export const PDF_PAGES_REORDERED_EVENT = "pdf-pages-reordered";
export const PDF_EDITOR_BUSY_EVENT = "pdf-editor-busy";

export type SidebarPdfAction =
	| "compress"
	| "watermark"
	| "page-numbers"
	| "save";

export type PagePdfAction = "rotate-page" | "delete-page" | "reorder-pages";

export type PdfEditorAction = SidebarPdfAction | PagePdfAction;

export type PdfFilesChangedDetail = {
	files: File[];
};

export type PdfPreviewPageRef = {
	fileIndex: number;
	pageNumber: number;
	renderIndex: number;
};

export type PdfPreviewRenderedDetail = {
	pages: PdfPreviewPageRef[];
};

export type PdfEditorActionDetail = {
	action: PdfEditorAction;
	pageIndex?: number;
	toIndex?: number;
	watermarkText?: string;
};

export type PdfEditorDocumentUpdatedDetail = {
	pdfBytes: Uint8Array | null;
	pageRotations?: number[];
};

export type PdfPageRotationChangedDetail = {
	pageIndex: number;
	rotation: number;
};

export type PdfPageDeletedDetail = {
	pageIndex: number;
	pdfBytes: Uint8Array | null;
	pageRotations: number[];
};

export type PdfPagesReorderedDetail = {
	fromIndex: number;
	toIndex: number;
	pdfBytes: Uint8Array | null;
	pageRotations: number[];
};

export type PdfEditorBusyDetail = {
	isBusy: boolean;
	label?: string;
};
