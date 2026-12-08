import type { SpendlyError } from '../api/types'

export function isSpendlyError(err: unknown): err is SpendlyError {
  return typeof err === 'object' && err !== null && 'kind' in err
}

export function describeError(err: unknown): { title: string; detail: string } {
  if (!isSpendlyError(err)) {
    return {
      title: 'Something went wrong',
      detail: 'Your saved data is untouched. Try that action again.',
    }
  }
  switch (err.kind) {
    case 'unsupported-file-type':
      return {
        title: 'Unsupported file format',
        detail: `Accepted formats: ${err.accepted.join(', ')}.`,
      }
    case 'pdf-no-table':
      return {
        title: 'No transaction table found in this PDF',
        detail: 'Try exporting a CSV or Excel statement from your bank instead.',
      }
    case 'pdf-password-required':
      return {
        title: 'This PDF is password-protected',
        detail: 'Enter the document password to read its rows.',
      }
    case 'parse-failed':
      return {
        title: 'Could not read the statement',
        detail: `Reading stopped during the ${err.stage} step. Your existing data is safe.`,
      }
    case 'draft-not-found':
      return {
        title: 'Draft not found',
        detail: 'This import draft may have been committed or discarded.',
      }
    case 'commit-failed':
      return {
        title: 'Import did not save',
        detail: 'Nothing was written and your review draft is still intact.',
      }
    case 'storage-quota-exceeded':
      return {
        title: 'Browser storage is full',
        detail: 'Export a backup from Imports before clearing older data.',
      }
    case 'invalid-backup-file':
      return {
        title: 'Invalid backup file',
        detail: 'Choose a backup JSON file previously exported from Spendly.',
      }
    default:
      return {
        title: 'Something went wrong',
        detail: 'Your saved data is untouched. Please try again.',
      }
  }
}
