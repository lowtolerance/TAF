"""Provision only the named Wi-Fi partition on an E14 radio board."""
import argparse
import csv
from getpass import getpass
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="build sample data only")
    mode.add_argument("--port", help="serial port of a flashed radio build")
    args = parser.parse_args()
    components = Path(os.environ["IDF_PATH"]) / "components"
    generator = components / "nvs_flash/nvs_partition_generator/nvs_partition_gen.py"
    parttool = components / "partition_table/parttool.py"
    ssid = "TAF-test" if args.check else input("Wi-Fi SSID: ")
    password = "fixture-only" if args.check else getpass("Wi-Fi passphrase: ")
    if not 1 <= len(ssid.encode()) <= 31 or not 8 <= len(password.encode()) <= 63:
        parser.error("Expected SSID 1–31 bytes and passphrase 8–63 bytes")
    if any(c in ssid+password for c in "\r\n\0"):
        parser.error("Newlines and NUL are not supported")
    with tempfile.TemporaryDirectory() as directory:
        base = Path(directory)
        with (base / "wifi.csv").open("w", encoding="utf8", newline="") as stream:
            csv.writer(stream).writerows([
                ["key", "type", "encoding", "value"],
                ["wifi", "namespace", "", ""],
                ["ssid", "data", "string", ssid],
                ["password", "data", "string", password],
            ])
        subprocess.run([sys.executable, str(generator), "generate", "wifi.csv",
                        "wifi.bin", "0x4000"], cwd=base, check=True)
        if (base / "wifi.bin").stat().st_size != 0x4000:
            raise ValueError("Invalid Wi-Fi partition size")
        if args.port:
            subprocess.run([sys.executable, str(parttool), "--port", args.port,
                            "write_partition", "--partition-name=taf_net",
                            "--input=wifi.bin"], cwd=base, check=True)


if __name__ == "__main__":
    main()
