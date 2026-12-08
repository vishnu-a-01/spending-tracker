import { create } from 'zustand'
import type { ColumnRole, DraftRow, ImportDraft, RowIssue } from '../api/types'

interface DraftSnapshot {
  rows: DraftRow[]
  columnRoles: Record<string, ColumnRole>
}

interface ImportDraftState {
  draftId: string | null
  fileName: string
  columns: ImportDraft['columns']
  columnRoles: Record<string, ColumnRole>
  rows: DraftRow[]
  issues: RowIssue[]
  undoStack: DraftSnapshot[]
  redoStack: DraftSnapshot[]
  loadDraft: (draft: ImportDraft) => void
  setColumnRole: (columnId: string, role: ColumnRole) => void
  toggleRowSelected: (rowId: string) => void
  updateCell: (rowId: string, columnId: string, raw: string) => void
  setIssues: (issues: RowIssue[]) => void
  undo: () => void
  redo: () => void
  clearDraft: () => void
}

export const useImportDraftStore = create<ImportDraftState>((set, get) => ({
  draftId: null,
  fileName: '',
  columns: [],
  columnRoles: {},
  rows: [],
  issues: [],
  undoStack: [],
  redoStack: [],

  loadDraft: (draft) => {
    const columnRoles: Record<string, ColumnRole> = {}
    for (const col of draft.columns) {
      columnRoles[col.id] = col.suggestedRole
    }
    set({
      draftId: draft.draftId,
      fileName: draft.fileName,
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
      columns: [],
      columnRoles: {},
      rows: [],
      issues: [],
      undoStack: [],
      redoStack: [],
    }),
}))
