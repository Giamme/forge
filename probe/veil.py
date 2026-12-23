# veil.py BMP X Y SCALE WIDTH: what lies over the page in the window at X, Y: the colours down two lines of it, and how round its corners are
import struct, sys
data = open(sys.argv[1], 'rb').read()
x0, y0, scale, wide = int(float(sys.argv[2])), int(float(sys.argv[3])), float(sys.argv[4]), int(float(sys.argv[5]))
offset, = struct.unpack_from('<I', data, 10)
width, height = struct.unpack_from('<ii', data, 18)
step = struct.unpack_from('<H', data, 28)[0] // 8
row = (width * step + 3) // 4 * 4
def at(x, y):
    x, y = int((x0 + x) * scale), int((y0 + y) * scale)
    if not (0 <= x < width and 0 <= y < abs(height)): return None
    line = (height - 1 - y) if height > 0 else y
    b, g, r = data[offset + line * row + x * step: offset + line * row + x * step + 3]
    return '#%02x%02x%02x' % (r, g, b)
for x in (150, 250, 560, 900):
    runs = []
    for y in range(0, 70):
        c = at(x, y)
        if not runs or runs[-1][0] != c: runs.append([c, y, y])
        runs[-1][2] = y
    print(f'    down the line x {x}: ' + ', '.join(f'{c} {a}-{b}' for c, a, b in runs[:14]))
left = [next((x for x in range(0, 60) if at(x, y) == at(100, y)), None) for y in range(0, 40)]
print('    the page begins, row by row at the left:', left)
right = [next((x for x in range(0, 60) if at(wide - 1 - x, y) == at(wide - 100, y)), None) for y in range(0, 40)]
print('    and ends, from the right:', right)
