import { forge } from './~kit/forge-kit.js'

const key = document.getElementById('copy')
key.addEventListener('click', async () => {
  key.textContent = await forge.ui.copy({ text: 'from the left' }).then(
    () => 'Copied',
    ({ message }) => message,
  )
})
