import hashlib
import sys
from pathlib import Path
from update import header, transmit


class Receiver:
    def __init__(self):
        self.expected = 0
        self.data = bytearray()

    def write(self, block):
        if not self.expected:
            assert len(block) == 40 and block[:4] == b"TAF9"
            self.expected = int.from_bytes(block[4:8], "little")
            self.digest = block[8:]
        else:
            assert len(block) == min(512, self.expected - len(self.data))
            self.data.extend(block)

    def readline(self, size):
        if len(self.data) < self.expected:
            return b"TAF9 NEXT\n"
        assert hashlib.sha256(self.data[:-32]).digest() == self.digest
        return b"TAF9 TRIAL\n"


if len(sys.argv) > 1:
    image = Path(sys.argv[1]).read_bytes()
else:
    body = bytearray(1010)
    body[0], body[23] = 0xE9, 1
    body[80:93] = b"taf_a2_update"
    image = body + hashlib.sha256(body).digest()
receiver = Receiver()
transmit(receiver, image)
assert receiver.data == image
for offset in [0, 23, 80, -35, -1]:
    bad = bytearray(image)
    bad[offset] ^= 1
    try:
        header(bad)
    except ValueError:
        continue
    raise AssertionError("invalid image accepted")
print("TAF update sender and integrity checks passed", len(image), "bytes")
