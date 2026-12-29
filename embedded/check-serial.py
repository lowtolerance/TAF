"""Linux integration test using a disposable PTY and the real pyserial bridge."""
import binascii
import os
import pty
import select
import struct
import subprocess
import sys


def receive(fd, size):
    data = bytearray()
    while len(data) < size:
        if not select.select([fd], [], [], 8)[0]:
            raise TimeoutError("No panel traffic")
        data.extend(os.read(fd, size - len(data)))
    return data


def expect(fd, kind, seq):
    header = receive(fd, 8)
    magic, version, code, number, size = struct.unpack("<2sBBHH", header)
    assert (magic, version, code, number) == (b"TF", 1, kind, seq)
    assert 0 < size <= 1200
    payload = receive(fd, size)
    checksum, = struct.unpack("<H", receive(fd, 2))
    assert binascii.crc_hqx(header + payload, 65535) == checksum
    return payload


def send(fd, kind, seq, payload=b""):
    raw = struct.pack("<2sBBHH", b"TF", 1, kind, seq, len(payload)) + payload
    packet = raw + struct.pack("<H", binascii.crc_hqx(raw, 65535))
    os.write(fd, packet[:3])
    os.write(fd, packet[3:])


def check(master, slave):
    command = ["node", "embedded/panel.mjs", "--python", sys.executable, "--port", slave]
    with subprocess.Popen(command) as host:
        try:
            first = expect(master, 1, 1)
            assert b"Boost  OFF" in first[::2]
            send(master, 3, 1)
            send(master, 5, 1, bytes([4]))
            assert len(expect(master, 2, 2)) < len(first)
            send(master, 4, 1)  # drop the delta and request a full refresh
            second = expect(master, 1, 2)
            assert b"Boost   ON" in second[::2]
            send(master, 3, 2)
            send(master, 4, 0)  # idle reboot, no further app redraw
            assert expect(master, 1, 3) == second
            send(master, 3, 3)
            send(master, 5, 3, bytes([5]))
            assert host.wait(8) == 0
        finally:
            if host.poll() is None:
                host.kill()


if __name__ == "__main__":
    master_fd, slave_fd = pty.openpty()
    try:
        check(master_fd, os.ttyname(slave_fd))
        print("Serial PTY passed button, delta, resync and clean shutdown")
    finally:
        os.close(slave_fd)
        os.close(master_fd)
