"""Send a locally built A2 firmware image to a physically armed UART receiver."""
import hashlib
import struct
import sys
import time
from pathlib import Path

LIMIT = 2 * 1024 * 1024


def header(image):
    if not 512 <= len(image) <= LIMIT or image[0] != 0xE9 or image[23] != 1:
        raise ValueError("Expected a hashed ESP-IDF app image")
    if image[80:112].split(b"\0")[0] != b"taf_a2_update":
        raise ValueError("Expected the A2 update profile")
    digest = hashlib.sha256(image[:-32]).digest()
    if digest != image[-32:]:
        raise ValueError("Image digest mismatch")
    return b"TAF9" + struct.pack("<I", len(image)) + digest


def transmit(link, image):
    def expect(token):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            line = link.readline(160).strip()
            if line == b"TAF9 " + token:
                return
            if line.startswith(b"TAF9 "):
                raise RuntimeError("Device rejected the transfer or replied out of sequence")
        raise TimeoutError("No acknowledgement. Check physical update mode and power.")

    link.write(header(image))
    for offset in range(0, len(image), 512):
        expect(b"NEXT")
        link.write(image[offset:offset+512])
    expect(b"TRIAL")


def main(args):
    if len(args) != 3 or args[-1] != "--confirm-update":
        raise ValueError("Expected PORT IMAGE --confirm-update")
    port, name, _ = args
    with Path(name).open("rb") as source:
        image = source.read(LIMIT+1)
    header(image)
    import serial
    with serial.Serial(port=None, baudrate=115200, timeout=1, write_timeout=5) as link:
        link.dtr = link.rts = False
        link.port = port
        link.open()
        transmit(link, image)
    print("Trial staged. Select on the device to keep it within 30 seconds or Back to revert.")


if __name__ == "__main__":
    main(sys.argv[1:])
