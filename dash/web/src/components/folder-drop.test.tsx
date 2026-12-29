// A folder that is dragged onto a place that takes folders.
import { render, screen } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { appWindow } from '@/test/app-window'
import { drags } from '@/test/drops'
import { FolderDrop } from './folder-drop'

afterEach(() => vi.restoreAllMocks())

function place() {
  const onFolders = vi.fn()
  render(
    <FolderDrop says="Drop it here" onFolders={onFolders}>
      <p>The list</p>
    </FolderDrop>,
  )
  return { onFolders, list: screen.getByText('The list'), said: vi.spyOn(toast, 'add').mockReturnValue('') }
}

describe('a place that takes folders', () => {
  it('says so while one is over it, and hears where the window says that they are', async () => {
    const own = appWindow('darwin')
    const { onFolders, list, said } = place()
    const drop = async (paths: string[]) => {
      expect(drags('drop', list)).toBe(true)
      const [asked] = own.said('forge:files:KEY7:')
      own.asks({ kind: 'files', id: asked.split(':')[3], paths })
      await act(async () => {})
    }
    expect(drags('dragOver', list, ['text/plain'])).toBe(false)
    drags('dragEnter', list)
    expect(drags('dragOver', list)).toBe(true)
    expect(screen.getByText('Drop it here')).toBeInTheDocument()
    await drop(['/home/me/shop', '/home/me/notes'])
    expect(screen.queryByText('Drop it here')).toBeNull()
    expect(onFolders.mock.calls).toEqual([[['/home/me/shop', '/home/me/notes']]])
    expect(own.said('forge:front')).toHaveLength(1) // in front of the program that they came from

    await drop([]) // a picture out of a browser
    expect(onFolders).toHaveBeenCalledTimes(1)
    expect(said).toHaveBeenCalledWith(expect.objectContaining({ description: 'What was dropped is no folder on this computer.' }))
  })

  it('is a place like any other in a browser, which does not say where a folder is', () => {
    const { list } = place()
    drags('dragEnter', list)
    expect(drags('dragOver', list)).toBe(false)
    expect(screen.queryByText('Drop it here')).toBeNull()
  })
})
