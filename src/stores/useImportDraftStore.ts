import { create } from 'zustand'
import type {
  ColumnRole,
  DraftCell,
  DraftRow,
  ImportDraft,
  ImportMetadata,
  RowIssue,
} from '../api/types'

interface DraftSnapshot {
  rows: DraftRow[]
  columnRoles: Record<string, ColumnRole>
}

interface ImportDraftState {
  draftId: string | null
  fileName: string
  metadata: ImportMetadata | null
  columns: ImportDraft['columns']
  columnRoles: Record<string, ColumnRole>
  rows: DraftRow[]
  issues: RowIssue[]
  undoStack: DraftSnapshot[]
  redoStack: DraftSnapshot[]
  loadDraft: (draft: ImportDraft) => void
  setColumnRole: (columnId: string, role: ColumnRole) => void
  toggleRowSelected: (rowId: string) => void
  toggleAllSelected: (selected: boolean) => void
  updateCell: (rowId: string, columnId: string, raw: string) => void
  addRow: () => DraftRow
  deleteSelectedRows: () => void
  setIssues: (issues: RowIssue[]) => void
  undo: () => void
  redo: () => void
  clearDraft: () => void
}

export const useImportDraftStore = create<ImportDraftState>((set, get) => ({
  draftId: null,
  fileName: '',
  metadata: null,
  columns: [],
  columnRoles: {},
  rows: [],
  issues: [],
  undoStack: [],
  redoStack: [],

  loadDraft: (draft) => {
    const columnRoles: Record<string, ColumnRole> = {}
    for (const col of draft.columns) {
      columnRoles[col.id] = draft.columnRoles?.[col.id] ?? col.suggestedRole
    }
    set({
      draftId: draft.draftId,
      fileName: draft.fileName,
      metadata: draft.metadata ?? null,
      columns: draft.columns,
      columnRoles,
      rows: draft.rows,
      issues: draft.issues,
      undoStack: [],
      redoStack: [],
    })
  },

  setColumnRole: (columnId, role) => {
    const { rows, columnRoles, undoStack } = get()
    set({
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: [],
      columnRoles: { ...columnRoles, [columnId]: role },
    })
  },

  toggleRowSelected: (rowId) => {
    const { rows, columnRoles, undoStack } = get()
    set({
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: [],
      rows: rows.map((r) => (r.rowId === rowId ? { ...r, selected: !r.selected } : r)),
    })
  },

  toggleAllSelected: (selected) => {
    const { rows, columnRoles, undoStack } = get()
    set({
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: [],
      rows: rows.map((r) => ({ ...r, selected })),
    })
  },

  updateCell: (rowId, columnId, raw) => {
    const { rows, columnRoles, undoStack } = get()
    set({
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: [],
      rows: rows.map((r) => {
        if (r.rowId !== rowId) return r
        const editedColumns = r.editedColumns.includes(columnId)
          ? r.editedColumns
          : [...r.editedColumns, columnId]
        return {
          ...r,
          editedColumns,
          cells: {
            ...r.cells,
            [columnId]: { ...r.cells[columnId], raw },
          },
        }
      }),
    })
  },

  addRow: () => {
    const { rows, columns, columnRoles, undoStack } = get()
    const cells: Record<string, DraftCell> = {}
    for (const col of columns) cells[col.id] = { raw: '' }
    const nextNumber =
      rows.length > 0 ? Math.max(...rows.map((r) => r.rowNumber)) + 1 : 1
    const newRow: DraftRow = {
      rowId: `manual${Date.now().toString(36).slice(-5)}`,
      rowNumber: nextNumber,
      selected: true,
      isDuplicate: false,
      editedColumns: columns.map((c) => c.id),
      cells,
    }
    set({
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: [],
      rows: [newRow, ...rows],
    })
    return newRow
  },

  deleteSelectedRows: () => {
    const { rows, columnRoles, undoStack } = get()
    set({
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: [],
      rows: rows.filter((r) => !r.selected),
    })
  },

  setIssues: (issues) => set({ issues }),

  undo: () => {
    const { undoStack, redoStack, rows, columnRoles } = get()
    if (undoStack.length === 0) return
    const previous = undoStack[undoStack.length - 1]
    set({
      rows: previous.rows,
      columnRoles: previous.columnRoles,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, { rows, columnRoles }],
    })
  },

  redo: () => {
    const { undoStack, redoStack, rows, columnRoles } = get()
    if (redoStack.length === 0) return
    const next = redoStack[redoStack.length - 1]
    set({
      rows: next.rows,
      columnRoles: next.columnRoles,
      undoStack: [...undoStack, { rows, columnRoles }],
      redoStack: redoStack.slice(0, -1),
    })
  },

  clearDraft: () =>
    set({
      draftId: null,
      fileName: '',
      metadata: null,
      columns: [],
      columnRoles: {},
      rows: [],
      issues: [],
      undoStack: [],
      redoStack: [],
    }),
}))
