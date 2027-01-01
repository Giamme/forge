// Without a graphics card that the browser draws with there is nothing to switch: no key, and the setting says why.
import { screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderPanel } from '@/test/panel'
import AppSettingsPanel from '@/panels/app-settings'
import { EffectsKey } from './EffectsKey'

it('has no flame, and a setting that says why it cannot be turned', async () => {
  await renderPanel(
    <>
      <EffectsKey />
      <AppSettingsPanel />
    </>,
  )
  const setting = await screen.findByRole('switch', { name: 'Background effects' })
  await waitFor(() => expect(setting).toHaveAttribute('aria-disabled', 'true'))
  expect(screen.getByText(/it takes a graphics card/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Background effects' })).toBeNull()
})
