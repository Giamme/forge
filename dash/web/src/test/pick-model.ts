// pickModel presses a key that asks for a model (panels/model-picker.tsx) and takes the first one its filter finds. The
// test gives the scan: '/app/models': SCAN (test/models.ts).
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

export async function pickModel(key: HTMLElement, filter: string) {
  await userEvent.click(key)
  await userEvent.type(await screen.findByRole('combobox', { name: 'Filter models' }), `${filter}{Enter}`)
}
