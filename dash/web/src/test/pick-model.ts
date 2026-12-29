// pickModel presses a key that asks for a model (panels/model-picker.tsx) and takes the first one its filter finds, and
// findModel one that asks for a model at an effort (panels/spec-finder.tsx). The test gives the scan: '/app/models': SCAN
// (test/models.ts).
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect } from 'vitest'

export async function pickModel(key: HTMLElement, filter: string) {
  await userEvent.click(key)
  await userEvent.type(await screen.findByRole('combobox', { name: 'Filter models' }), `${filter}{Enter}`)
}

export async function findModel(key: HTMLElement, words: string) {
  await userEvent.click(key)
  const field = await screen.findByRole('combobox', { name: 'Find a model' })
  await waitFor(() => expect(screen.queryByText('Reading the models of this machine.')).toBeNull())
  await userEvent.type(field, `${words}{Enter}`)
}
