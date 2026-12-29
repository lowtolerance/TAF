"""Forward the binary panel stream between the Node host and one local USB port."""
import os
import sys
import threading

try:
    import serial
except ImportError:
    sys.exit("Install pyserial in this Python environment with python -m pip install pyserial==3.5")


def relay(port):
    done = threading.Event()

    def transmit():
        try:
            while data := os.read(sys.stdin.fileno(), 2048):
                if port.write(data) != len(data):
                    raise OSError("Incomplete USB write")
        finally:
            done.set()

    # os.read avoids buffered stdin shutdown locks on unplug. The read
    # timeout bounds shutdown after the host closes its end of the pipe.
    threading.Thread(target=transmit, daemon=True).start()
    while not done.is_set():
        data = port.read(max(1, min(256, port.in_waiting)))
        if data:
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()


if __name__ == "__main__":
    if sys.platform == "win32":
        import msvcrt
        for stream in (sys.stdin, sys.stdout):
            msvcrt.setmode(stream.fileno(), os.O_BINARY)
    try:
        with serial.Serial(sys.argv[1], 115200, timeout=0.05, write_timeout=1) as device:
            relay(device)
    except (OSError, ValueError) as error:
        sys.exit(str(error))
