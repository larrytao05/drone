#!/usr/bin/env python3
"""Relay the Gazebo gimbal camera to stdout as length-prefixed JPEG frames.

Runs inside the PX4 Gazebo container through `docker exec -i`, so frames leave the
isolated namespace over the exec pipe and no port is published. Each frame is
FRAME_MAGIC, the JPEG length (uint32) and the simulation time in milliseconds
(uint64), big-endian, followed by the JPEG bytes. Only the newest frame is sent:
a frame that arrives while another is being encoded replaces the one waiting.
"""

from __future__ import annotations

import argparse
import io
import struct
import sys
import threading
import time
from typing import Any, Iterable, Optional

FRAME_MAGIC = b"SIMF"
FRAME_HEADER = struct.Struct(">4sIQ")
MAX_FRAME_BYTES = 2 * 1024 * 1024
CAMERA_TOPIC_SUFFIX = "/sensor/camera/image"
RGB_INT8 = 3


def pick_camera_topic(topics: Iterable[str]) -> Optional[str]:
    """Return the gimbal camera image topic, or None while Gazebo has not advertised it."""
    matches = sorted(topic for topic in topics if topic.endswith(CAMERA_TOPIC_SUFFIX))
    return matches[0] if matches else None


def pack_frame(jpeg: bytes, sim_time_ms: int) -> bytes:
    if not 0 < len(jpeg) <= MAX_FRAME_BYTES:
        raise ValueError(f"JPEG frame of {len(jpeg)} bytes is outside the allowed size.")
    return FRAME_HEADER.pack(FRAME_MAGIC, len(jpeg), max(0, sim_time_ms)) + jpeg


def encode_jpeg(width: int, height: int, rgb: bytes, quality: int) -> bytes:
    from PIL import Image

    if len(rgb) != width * height * 3:
        raise ValueError("Camera frame size does not match its dimensions.")
    out = io.BytesIO()
    Image.frombytes("RGB", (width, height), rgb).save(out, format="JPEG", quality=quality)
    return out.getvalue()


def run_feed(args: argparse.Namespace) -> int:
    from gz.msgs10.image_pb2 import Image as GzImage
    from gz.transport13 import Node

    node = Node()
    deadline = time.monotonic() + args.max_runtime
    topic_deadline = time.monotonic() + args.topic_timeout
    topic = None
    while topic is None:
        topic = pick_camera_topic(node.topic_list())
        if topic is None:
            if time.monotonic() >= topic_deadline:
                print("No Gazebo camera topic was advertised.", file=sys.stderr)
                return 2
            time.sleep(0.5)

    latest: list[Any] = [None]
    arrived = threading.Condition()

    def on_image(message: Any) -> None:
        with arrived:
            latest[0] = message
            arrived.notify()

    if not node.subscribe(GzImage, topic, on_image):
        print(f"Could not subscribe to {topic}.", file=sys.stderr)
        return 2

    out = sys.stdout.buffer
    while time.monotonic() < deadline:
        with arrived:
            if latest[0] is None:
                arrived.wait(timeout=1.0)
            message, latest[0] = latest[0], None
        if message is None:
            continue
        if message.pixel_format_type != RGB_INT8:
            print(f"Unsupported camera pixel format {message.pixel_format_type}.", file=sys.stderr)
            return 2
        stamp = message.header.stamp
        frame = pack_frame(
            encode_jpeg(message.width, message.height, message.data, args.quality),
            stamp.sec * 1000 + stamp.nsec // 1_000_000,
        )
        try:
            out.write(frame)
            out.flush()
        except (BrokenPipeError, OSError):
            return 0
    return 0


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--quality", type=int, default=70, choices=range(30, 96), metavar="30-95")
    parser.add_argument("--topic-timeout", type=float, default=120.0, help="Seconds to wait for the camera topic.")
    parser.add_argument("--max-runtime", type=float, default=900.0, help="Seconds after which the feed stops.")
    return parser.parse_args(argv)


if __name__ == "__main__":
    sys.exit(run_feed(parse_args()))
