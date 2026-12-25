// The rules by which a part of the page fits its room (@container) tell lengths in the page's own pixels, and that is what
// browsers compare today. WebKit before WebKitGTK 2.54 compares with the room as it is drawn, and the interface size is a zoom:
// at 125% a panel counted as a quarter wider than it is, and cut names to show what it had no room for. (Its source takes the
// zoom out only for a container whose size is a fixed length, which none of the app's is.) There the rules are told as drawn,
// too, and anew at every size. WebKitGTK 2.54 has them right, and scales the lengths that are a part of a container twice.
interface Told {
  of: CSSStyleSheet | CSSGroupingRule
  rule: CSSRule
  said: string // as its sheet has it
}

let told: Told[] | undefined
let twice = false // 100cqi is scaled twice
let at = 1

// tellContainers makes the rules, and --fd-cqi, which is what 100cqi is to be multiplied by, right for a zoom of the page. Only
// what the page starts with is told: the sheet of the 3D map comes later, and that map stands outside the zoom (stage.css).
export function tellContainers(zoom: number): void {
  if (!told) {
    const engine = ask()
    twice = engine.twice
    told = engine.drawn ? [...document.styleSheets].flatMap(rulesOf) : []
  }
  if (zoom === at) return
  at = zoom
  if (twice) document.documentElement.style.setProperty('--fd-cqi', String(1 / zoom))
  for (const one of told) {
    const place = [...one.of.cssRules].indexOf(one.rule)
    one.of.deleteRule(place)
    one.of.insertRule(asDrawn(one.said, zoom), place)
    one.rule = one.of.cssRules[place]
  }
}

// asDrawn is a rule, with those in it, whose lengths are as large as a zoom draws them. What it says of its elements stays, and
// their names: Tailwind makes a class of the rule itself, .\[\@container_panel_\(max-height\:260px\)\]\:hidden.
export function asDrawn(rule: string, zoom: number): string {
  return rule.replace(/(?<!\\)@container[^{]*/g, (head) => head.replace(/[\d.]+(?=px)/g, (length) => String(Number(length) * zoom)))
}

function rulesOf(of: CSSStyleSheet | CSSGroupingRule): Told[] {
  return [...of.cssRules].flatMap((rule) => {
    if ('containerQuery' in rule) return [{ of, rule, said: rule.cssText }]
    return 'cssRules' in rule ? rulesOf(rule as CSSGroupingRule) : []
  })
}

// ask looks at a container of 100 pixels that is drawn at half its size, which nobody sees.
function ask(): { drawn: boolean; twice: boolean } {
  const probe = document.createElement('div')
  probe.style.cssText = 'position: absolute; width: 100px; height: 1px; visibility: hidden; zoom: 0.5'
  probe.innerHTML = `<style>@container fd-probe (max-width: 75px) { [data-fd-probe] { z-index: 1 } }</style>
    <div style="container: fd-probe / inline-size"><div data-fd-probe style="width: 100cqi"></div></div>`
  document.body.append(probe)
  const inside = probe.querySelector<HTMLElement>('[data-fd-probe]')!
  const drawn = getComputedStyle(inside).zIndex === '1'
  const width = inside.offsetWidth // a test lays nothing out, and says 0
  probe.remove()
  return { drawn, twice: width > 0 && width < 75 }
}
