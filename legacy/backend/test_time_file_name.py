import unittest

from time_file_name import parse_time_file_name


class TimeFileNameTest(unittest.TestCase):
    def test_name_rest_is_opaque(self):
        values = [
            ("20260505_12345509+09.png", ".png"),
            ("20250203_19230102+09_xx.zzz", "_xx.zzz"),
            ("20250203_19230102+09xxxyy.yy", "xxxyy.yy"),
            ("20250203_19230102+09", ""),
        ]
        for file_name, name_rest in values:
            with self.subTest(file_name=file_name):
                parsed = parse_time_file_name(file_name)
                self.assertEqual(parsed["nameRest"], name_rest)

    def test_time_and_timezone(self):
        parsed = parse_time_file_name("20260505_12345509+09.png")
        self.assertEqual(parsed["timeText"], "20260505_12345509+09")
        self.assertEqual(parsed["timeAtTimezone"], 540)
        self.assertEqual(parsed["timeAt"].microsecond, 90000)

    def test_invalid_name(self):
        for file_name in ["image.png", "20261305_12345509+09.png", "20260505_12345509+15.png"]:
            with self.subTest(file_name=file_name):
                with self.assertRaises(RuntimeError):
                    parse_time_file_name(file_name)


if __name__ == "__main__":
    unittest.main()
