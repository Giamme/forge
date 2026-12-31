// way-signs.js: icons for the ways of working and their tools that the kit does not have. They join the kit's own, as those
// of signs.js do.
import { ICONS } from '../~kit/icons.js'

Object.assign(ICONS, {
  'way-sculpt': '<path d="M3 20h18"/><path d="M5 20c0-6 3-9 7-9s7 3 7 9"/><path d="m13 11 6.500-7.500 1.500 1.500-6.500 7"/>',
  'brush-draw': '<path d="M2.500 18c5 0 5.500-10 9.500-10s4.500 10 9.500 10"/><path d="M12 5V2.500M9.800 4.200 12 2l2.200 2.200" opacity=".55"/>',
  'brush-clay': '<path d="M2.500 18H7l1.800-6h6.400L17 18h4.500"/><path d="M9 8.500h6M10 5.500h4" opacity=".55"/>',
  'brush-inflate': '<path d="M2.500 18.500H8a5.500 5.500 0 1 1 8 0h5.500"/><path d="M12 6V3M6.800 9 4.700 6.900M17.200 9l2.100-2.100" opacity=".55"/>',
  'brush-layer': '<path d="M2.500 18H7v-6h10v6h4.500"/><path d="M12 8.500v-5M9.800 5.700 12 3.500l2.200 2.200" opacity=".55"/>',
  'brush-crease': '<path d="M2.500 9c6 0 8.500 2 9.500 10 1-8 3.500-10 9.500-10"/><path d="M12 3v5M9.800 5.800 12 8l2.200-2.200" opacity=".55"/>',
  'brush-pinch': '<path d="M2.500 18c7 0 8.500-3 9.500-9 1 6 2.500 9 9.500 9"/><path d="M3.500 7h4.500M6 5l2 2-2 2M20.500 7H16M18 5l-2 2 2 2" opacity=".55"/>',
  'brush-smooth': '<path d="M2.500 8c1.600-3 3.200-3 4.800 0s3.200 3 4.700 0 3.100-3 4.700 0 3.200 3 4.800 0" opacity=".55"/><path d="M2.500 17c6-2.500 13-2.500 19 0"/>',
  'brush-flatten': '<path d="M2.500 18c3 0 3-5 6-5h7c3 0 3 5 6 5"/><path d="M8 13c0-6 8-6 8 0" stroke-dasharray="2 2.200" opacity=".6"/>',
  'brush-scrape': '<path d="M2.500 18H8l2-3.500h4l2 3.500h5.500"/><path d="M5 12 16.500 6.500l1.500 3L8 13.500" opacity=".55"/>',
  'brush-fill': '<path d="M2.500 9C7 9 7 18 12 18s5-9 9.500-9"/><path d="M6.500 11.500h11" stroke-dasharray="2 2.200"/><path d="M12 3v5M9.800 5.800 12 8l2.200-2.200" opacity=".55"/>',
  'brush-pattern': '<path d="M2.500 17c1.200-3 3.500-3 4.700 0 1.200-3 3.500-3 4.800 0 1.300-3 3.600-3 4.800 0 1.200-3 3.500-3 4.700 0"/><circle cx="6" cy="7" r="1"/><circle cx="12" cy="7" r="1"/><circle cx="18" cy="7" r="1"/><circle cx="9" cy="10.500" r="1"/><circle cx="15" cy="10.500" r="1"/>',
  'brush-grab': '<path d="M2.500 18c4.500 0 4.500-5 7.500-9 1.500-2 4.500-1.500 5.500.5 1.500 3.500 1.500 8.500 6 8.500"/><path d="M14 4.500h6M17.800 2.300 20 4.500l-2.200 2.200" opacity=".55"/>',
  'brush-snake': '<path d="M2.500 19H7c2 0 2.500-2 2.500-5 0-5 2.500-9 9.500-10-3.500 2-5 5-5 9.500 0 4 .8 5.500 3 5.500h4.500"/>',
  'brush-twist': '<path d="M12 12a2 2 0 1 1 2-2.200c0 3-2 4.700-4.500 4.700S5 12.500 5 9.500 8 3.500 12 3.500s7.500 3 7.500 7.500-3.500 9-8 9"/><path d="m13.500 22-2.200-2 2.200-2.200" opacity=".55"/>',
  'brush-grow': '<circle cx="12" cy="12" r="3.500"/><path d="M14.500 9.500 19 5M15.500 5H19v3.500M9.500 14.500 5 19M8.500 19H5v-3.500"/>',
  'brush-mask': '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500a8.500 8.500 0 0 1 0 17Z" fill="currentColor"/>',
  'op-points': '<path d="M5 5h14v14H5Z" opacity=".45"/><circle cx="5" cy="5" r="2" fill="currentColor"/><circle cx="19" cy="5" r="2" fill="currentColor"/><circle cx="19" cy="19" r="2" fill="currentColor"/><circle cx="5" cy="19" r="2" fill="currentColor"/>',
  'op-edges': '<path d="M5 5v14h14V5" opacity=".45"/><path d="M4 5h16" stroke-width="3"/>',
  'op-faces': '<path d="M5 5h14v14H5Z" fill="currentColor" fill-opacity=".45"/><path d="M5 5h14v14H5Z"/>',
  'op-extrude': '<path d="M3 20h18v-6h-5V8H8v6H3Z"/><path d="M12 8V2.500M9.800 4.700 12 2.500l2.200 2.200" opacity=".6"/>',
  'op-inset': '<path d="M4 4h16v16H4Z"/><path d="M8.500 8.500h7v7h-7Z"/><path d="m4 4 4.500 4.500M20 4l-4.500 4.500M20 20l-4.500-4.500M4 20l4.500-4.500" opacity=".5"/>',
  'op-bevel': '<path d="M4 20V11l7-7h9"/><path d="M4 11V4h7" stroke-dasharray="2 2.200" opacity=".6"/>',
  'op-loopcut': '<path d="M5 5h14v14H5Z" opacity=".55"/><path d="M12 3v18" stroke-width="2"/>',
  'op-bridge': '<path d="M3 7h4v10H3M21 7h-4v10h4"/><path d="M7 9c3-2.500 7-2.500 10 0M7 15c3 2.500 7 2.500 10 0" opacity=".6"/>',
  'op-fill': '<path d="M12 4 4 10l3 10h10l3-10Z"/><path d="m8 15 4-6M12 17l4-6" opacity=".6"/>',
  'op-solidify': '<path d="M4 16 12 20l8-4M4 16v-4l8 4 8-4v4M12 16v4"/><path d="M12 12V5M9.800 7.200 12 5l2.200 2.200" opacity=".6"/>',
  mirrored: '<path d="M12 3v18" stroke-dasharray="2 2.200"/><path d="M8.500 6.500v11L3 17.500Z"/><path d="M15.500 6.500v11l5.500 0Z"/>',
})
