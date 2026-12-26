"""Drive independent Linux clients from the W10 test. stdout is terminal bytes."""

import json
import os
import select
import signal
import struct
import subprocess
import sys
import termios


def ssh():
    # OpenSSH reads the PTY geometry on startup and on SIGWINCH. Leave its
    # stdout attached to the harness pipe to inspect the bytes it delivers.
    master, slave = os.openpty()
    termios.tcsetwinsize(slave, (14, 40))
    with subprocess.Popen(["ssh", *sys.argv[2:]], stdin=slave) as child:
        os.close(slave)
        try:
            while child.poll() is None:
                if not select.select([sys.stdin], [], [], 0.1)[0]:
                    continue
                line = sys.stdin.readline()
                if not line:
                    break
                action = json.loads(line)
                if isinstance(action, list):
                    cols, rows = action
                    termios.tcsetwinsize(master, (rows, cols))
                    child.send_signal(signal.SIGWINCH)
                else:
                    os.write(master, bytes.fromhex(action))
        finally:
            os.close(master)
    return child.returncode


def telnet():
    import telnetlib as tn

    with tn.Telnet("127.0.0.1", int(sys.argv[2]), timeout=5) as client:
        sock = client.get_socket()

        def subneg(option, data):
            sock.sendall(tn.IAC + tn.SB + option + data.replace(tn.IAC, tn.IAC * 2) + tn.IAC + tn.SE)

        def resize(cols, rows):
            subneg(tn.NAWS, struct.pack("!HH", cols, rows))

        def negotiate(conn, command, option):
            if command == tn.WILL:
                conn.sendall(tn.IAC + tn.DO + option)
            elif command == tn.DO:
                conn.sendall(tn.IAC + tn.WILL + option)
                if option == tn.NAWS:
                    resize(40, 14)
            elif command == tn.SE and client.read_sb_data() == tn.TTYPE + b"\x01":
                subneg(tn.TTYPE, b"\x00" + os.environ["TERM"].encode("ascii"))

        client.set_option_negotiation_callback(negotiate)
        while True:
            ready, _, _ = select.select([sys.stdin, sock], [], [])
            if sock in ready:
                try:
                    sys.stdout.buffer.write(client.read_eager())
                    sys.stdout.buffer.flush()
                except EOFError:
                    return 0
            if sys.stdin in ready:
                line = sys.stdin.readline()
                if not line:
                    return 1
                action = json.loads(line)
                if isinstance(action, list):
                    resize(*action)
                else:
                    client.write(bytes.fromhex(action))


if __name__ == "__main__":
    sys.exit(ssh() if sys.argv[1] == "ssh" else telnet())
