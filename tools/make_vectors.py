"""Requests built by our monitor client, mon_client.py (not public), for astatdsp's tests/device.test.ts."""
import json, sys
sys.path.insert(0, sys.argv[2])  # python3 -I tools/make_vectors.py tests/vectors/monitor.json PATH/TO/mon_client's/folder
import mon_client as m
cases = []
def add(name, op, addr=0, payload=b'', n=None):
    cases.append({'name': name, 'op': op, 'addr': addr, 'payload': payload.hex(), 'n': n, 'bytes': m.request(op, addr, payload, n).hex()})
add('ping', 0)
add('peek panel ram', 1, 0xFFFD20, n=26)
add('peek 256', 1, 0x210000, n=256)
add('panel', 7)
add('play', 4)
add('stop', 5)
add('keys MODE down', 6, payload=(0x0153).to_bytes(2, 'big'))
add('keys AUDITION down+up', 6, payload=(0x0144).to_bytes(2, 'big') + (0x0044).to_bytes(2, 'big'))
add('knob slot 0x0B 56', 8, payload=bytes([0x0B, 56]))
add('stock dsp', 0x0C)
add('gate open', 0x0E, 1)
add('stage 3 bytes', 0x0D, 0xB400, bytes([1, 2, 0xFF]))
add('stage 128 bytes', 0x0D, 0xB480, bytes((7 * i + 3) & 0xFF for i in range(128)))
add('stage the last piece', 0x0D, 0xDD80, bytes(range(128)))
add('gate close', 0x0E, 0)
add('load 4868 nonce BEEF', 0x09, 0xB400, (0xBEEF).to_bytes(2, 'big'), n=4868)
add('load 218 nonce 0001', 0x09, 0xB400, (0x0001).to_bytes(2, 'big'), n=218)
replies = []
def rep(name, raw):
    try:
        r = m.parse(bytes.fromhex(raw)); r = {k: (v.hex() if isinstance(v, bytes) else v) for k, v in r.items()}
        replies.append({'name': name, 'bytes': raw, 'parsed': r})
    except m.MonError as e:
        replies.append({'name': name, 'bytes': raw, 'error': str(e)})
H = 'f000202901407f08'
rep('ping 3.0.05', H + '40' + '1805' + '41534d31' + 'f7')
rep('ping 3.0.03', H + '40' + '1803' + '41534d31' + 'f7')
rep('refused busy', H + '7f0405' + 'f7')
rep('play ok', H + '44f7')
rep('stop was playing', H + '4501f7')
rep('keys 2', H + '4602f7')
rep('knob ok', H + '48f7')
# (mon_client.parse has no words for 49, 4C, 4D, 4E: tests/device.test.ts reads those from mon.s's header)
rep('refused load no answer', H + '7f0907f7')
rep('refused gate not now', H + '7f0e09f7')
d = bytes(range(31)); rep('panel', H + '47' + ''.join(f'{x >> 4:02x}{x & 15:02x}' for x in d) + 'f7')
pk = bytes([0x4E, 0x4F, 0x56]); rep('peek 3', H + '41' + bytes(m.b7(0x110, 4)).hex() + bytes(m.b7(3, 2)).hex() + ''.join(f'{x >> 4:02x}{x & 15:02x}' for x in pk) + 'f7')
json.dump({'from': 'our monitor client mon_client.py (not public), request() and parse(), 26 Dec 2026', 'requests': cases, 'replies': replies}, open(sys.argv[1], 'w'), indent=1)
print(len(cases), len(replies))
