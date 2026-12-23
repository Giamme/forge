# lights.py BMP X Y SCALE: the three round buttons in the corner of a window that stands at X, Y: their boxes in points
import struct, sys
data = open(sys.argv[1], 'rb').read()
x0, y0, scale = int(float(sys.argv[2])), int(float(sys.argv[3])), float(sys.argv[4])
offset, = struct.unpack_from('<I', data, 10)
width, height = struct.unpack_from('<ii', data, 18)
bits, = struct.unpack_from('<H', data, 28)
step = bits // 8
row = (width * step + 3) // 4 * 4
def at(x, y):
    line = (height - 1 - y) if height > 0 else y
    b, g, r = data[offset + line * row + x * step: offset + line * row + x * step + 3]
    return r, g, b
kinds = {'close': lambda r, g, b: r > 200 and g < 130 and b < 130, 'minimise': lambda r, g, b: r > 200 and 150 < g < 215 and b < 110,
         'zoom': lambda r, g, b: r < 120 and g > 160 and b < 130, 'grey': lambda r, g, b: 190 < r < 225 and abs(r - g) < 6 and abs(g - b) < 6}
for name, like in kinds.items():
    spots = [(x, y) for y in range(int(60 * scale)) for x in range(int(110 * scale)) if like(*at(int(x0 * scale) + x, int(y0 * scale) + y))]
    if spots:
        xs, ys = [s[0] / scale for s in spots], [s[1] / scale for s in spots]
        print(f'    {name}: x {min(xs):.1f} to {max(xs) + 1 / scale:.1f}, y {min(ys):.1f} to {max(ys) + 1 / scale:.1f} ({len(spots)} dots)')
