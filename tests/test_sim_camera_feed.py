"""Unit tests for the Gazebo camera feed framing; Gazebo and Pillow are only needed in the container."""

import struct
import unittest

from scripts.sim_camera_feed import FRAME_MAGIC, MAX_FRAME_BYTES, pack_frame, parse_args, pick_camera_topic


class TestCameraFeed(unittest.TestCase):
    def test_picks_the_gimbal_camera_image_topic(self) -> None:
        topics = [
            "/clock",
            "/world/route/model/x500_gimbal_0/link/camera_link/sensor/camera/camera_info",
            "/world/route/model/x500_gimbal_0/link/camera_link/sensor/camera/image",
        ]
        self.assertEqual(pick_camera_topic(topics), topics[2])
        self.assertIsNone(pick_camera_topic(topics[:2]))

    def test_frame_header_is_magic_length_and_sim_time(self) -> None:
        frame = pack_frame(b"jpeg-bytes", 4321)
        self.assertEqual(struct.unpack(">4sIQ", frame[:16]), (FRAME_MAGIC, 10, 4321))
        self.assertEqual(frame[16:], b"jpeg-bytes")
        self.assertEqual(struct.unpack(">4sIQ", pack_frame(b"x", -5)[:16])[2], 0)

    def test_rejects_empty_and_oversized_frames(self) -> None:
        for bad in (b"", b"x" * (MAX_FRAME_BYTES + 1)):
            with self.assertRaises(ValueError):
                pack_frame(bad, 0)

    def test_quality_is_bounded(self) -> None:
        self.assertEqual(parse_args([]).quality, 70)
        with self.assertRaises(SystemExit):
            parse_args(["--quality", "100"])


if __name__ == "__main__":
    unittest.main()
