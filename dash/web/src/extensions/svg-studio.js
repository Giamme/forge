// svg-studio.js: SVG Studio's studio for the tests.
import { onTestFinished } from 'vitest'
import { Studio } from '../../../internal/extensions/builtin/svg/view/studio.js'

// studioOn is a studio that ends with its test, as one does with its page: what it has put off until nothing else is to
// be done draws nothing then.
export function studioOn(bridge, options) {
  const studio = new Studio(bridge, options)
  onTestFinished(() => {
    studio.draw = () => {}
  })
  return studio
}
