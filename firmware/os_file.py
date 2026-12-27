"""Decode and validate a Novation A-Station or K-Station OS update file (e.g. astat2102.syx). Reads files only.

The framing is read from the OS's own receiver and sender (OS 2.1.02: receive 0x14C6/0x1540/0x1508, send
0x10DC/0x11BA/0x1176; the update format is written up at
https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/a-station). Every message, after F0, is

    00 20 29 01 40 7F  <type>  00  <ver hi> <ver lo>  <14-bit, 0>  ...  F7

(40 = A-Station; the K-Station's file, kstat2101.syx, has 41 there and the same framing, 16 Dec 2026).

with 14-bit values sent as two 7-bit bytes, low first, and 32-bit values as five (14 + 14 + 4 bits).

    7F start:  <14-bit block count> <32-bit image length>, 10 zero bytes
    7E data:   <14-bit block number> <14-bit 32 = groups> <32 groups of 8 x 14-bit> <32-bit block sum> 5 zeros
               a group carries 7 big-endian 16-bit words as a 112-bit LSB-first stream of 14-bit pieces
    7D end:    <32-bit sum of every image word>, 10 zero bytes

A sum is the 32-bit total of the 16-bit words (the boot code checks an image in flash the same way).

    python3 -I os_file.py astat2102.syx [out.bin]
"""
import sys

HEADER = bytes.fromhex('00 20 29 01')
PRODUCTS = (0x40, 0x41)  # A-Station, K-Station


def v14(b):
    return b[0] | b[1] << 7


def v32(b):
    return (v14(b[0:2]) | v14(b[2:4]) << 14 | (b[4] & 0xF) << 28) & 0xFFFFFFFF


def word_sum(data):
    return sum(int.from_bytes(data[i:i + 2], 'big') for i in range(0, len(data), 2)) & 0xFFFFFFFF


def decode(raw):
    """Return (image, report lines). Raises ValueError on any check that fails."""
    msgs = [m[1:] for m in raw.split(b'\xf7') if m.startswith(b'\xf0')]
    for m in msgs:
        if m[:4] != HEADER or m[4] not in PRODUCTS or m[4] != msgs[0][4] or m[5] != 0x7F:
            raise ValueError('not an A-Station or K-Station OS message: %s' % m[:8].hex(' '))
    start, blocks, end = msgs[0], msgs[1:-1], msgs[-1]
    if (start[6], end[6]) != (0x7F, 0x7D) or any(m[6] != 0x7E for m in blocks):
        raise ValueError('expected 7F, 7E..., 7D')
    ver = start[8:10]
    count, length = v14(start[12:14]), v32(start[14:19])
    if count != len(blocks):
        raise ValueError('start says %d blocks, file has %d' % (count, len(blocks)))
    image = bytearray()
    for k, m in enumerate(blocks):
        if m[8:10] != ver or v14(m[12:14]) != k or v14(m[14:16]) != 32 or len(m) != 538:
            raise ValueError('block %d: bad header' % k)
        words = []
        for g in range(32):
            p = [v14(m[16 + g * 16 + i:18 + g * 16 + i]) for i in range(0, 16, 2)]
            words += [((p[i] >> 2 * i) | (p[i + 1] << (14 - 2 * i))) & 0xFFFF for i in range(7)]
        data = b''.join(w.to_bytes(2, 'big') for w in words)
        if word_sum(data) != v32(m[528:533]) or any(m[533:538]):
            raise ValueError('block %d: sum does not match' % k)
        image += data
    if len(image) != length:
        raise ValueError('length %#x, start says %#x' % (len(image), length))
    if word_sum(image) != v32(end[12:17]) or end[8:10] != ver:
        raise ValueError('end message: total sum does not match')
    desc_len = int.from_bytes(image[0x104:0x108], 'big')
    desc_blocks = int.from_bytes(image[0x108:0x10A], 'big')
    name = image[0x110:0x130].rstrip(b' \0').decode('ascii', 'replace')  # boot compares 0x110-0x137
    report = [
        'version bytes %s, %d blocks, %#x bytes, total sum %#010x: all checks pass' % (
            ver.hex(' '), count, length, word_sum(image)),
        'image descriptor: entry %s, length %#x, blocks %d, name %r, version word %s' % (
            image[0x100:0x104].hex(' '), desc_len, desc_blocks, name, image[0x138:0x13A].hex(' ')),
    ]
    return bytes(image), report


def p14(v):
    return bytes([v & 0x7F, (v >> 7) & 0x7F])


def p32(v):
    return p14(v & 0x3FFF) + p14((v >> 14) & 0x3FFF) + bytes([(v >> 28) & 0xF])


BLOCK = 448  # 32 groups x 7 words x 2 bytes


def encode(image, product=0x40):
    """The inverse of decode: an update file for `image` (version bytes from its word at 0x138). Its length
    must be a whole number of 448-byte blocks. encode(decode(f)[0]) == f for Novation's 2.1.02 file."""
    if int.from_bytes(image[0x104:0x108], 'big') != len(image):
        raise ValueError('descriptor length at 0x104 is not the image length (the writer uses the descriptor)')
    if len(image) + 4 > 0xFC00:
        raise ValueError('image %#x + its 4-byte sum would reach the OS identity page at 0x21FC00' % len(image))
    if len(image) % BLOCK:
        raise ValueError('image length %#x is not a whole number of %d-byte blocks' % (len(image), BLOCK))
    ver = bytes(image[0x138:0x13A])
    head = HEADER + bytes([product, 0x7F])
    count = len(image) // BLOCK
    out = bytearray()
    out += b'\xf0' + head + b'\x7f\x00' + ver + p14(0) + p14(count) + p32(len(image)) + bytes(10) + b'\xf7'
    for k in range(count):
        data = image[k * BLOCK:(k + 1) * BLOCK]
        body = bytearray()
        for g in range(32):
            words = [int.from_bytes(data[g * 14 + 2 * i:g * 14 + 2 * i + 2], 'big') for i in range(7)]
            s = sum(w << (16 * i) for i, w in enumerate(words))
            for j in range(8):
                body += p14((s >> (14 * j)) & 0x3FFF)
        out += (b'\xf0' + head + b'\x7e\x00' + ver + p14(0) + p14(k) + p14(32) + body
                + p32(word_sum(data)) + bytes(5) + b'\xf7')
    out += b'\xf0' + head + b'\x7d\x00' + ver + p14(0) + p32(word_sum(image)) + bytes(10) + b'\xf7'
    return bytes(out)


if __name__ == '__main__':
    img, lines = decode(open(sys.argv[1], 'rb').read())
    print('\n'.join(lines))
    if len(sys.argv) > 2:
        open(sys.argv[2], 'wb').write(img)
        print('wrote', sys.argv[2])
