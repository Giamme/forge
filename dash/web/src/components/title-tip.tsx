// The tip of whatever has only a title (lib/tips.ts): the browser's own would be in letters and colours that are nobody's
// here.
import { useSyncExternalStore } from 'react'
import { PopupHome } from '@/components/ui/popup-home'
import { TipWords, Tooltip, TooltipContent } from '@/components/ui/tooltip'
import { titleTip } from '@/lib/tips'

export function TitleTip() {
  const tip = useSyncExternalStore(titleTip.subscribe, titleTip.now)
  if (!tip) return null
  return (
    <PopupHome value={tip.home}>
      <Tooltip key={tip.id} open={tip.shows} disableHoverablePopup>
        <TooltipContent anchor={tip.anchor} side={tip.side}>
          <TipWords text={tip.text} keys={tip.keys} />
        </TooltipContent>
      </Tooltip>
    </PopupHome>
  )
}
