import unittest
from engine import simulate, tick, catalog, grade


class TestLessons(unittest.TestCase):
    def test_library(self):
        self.assertEqual(len(catalog()), 18)
        for i, l in enumerate(catalog()):
            keys = l["inputs"] + l["outputs"]
            p = dict(
                code=l["code"],
                nodes=[{"id": k} for k in keys + ["board"]],
                pins={k: j for j, k in enumerate(keys)},
            )
            self.assertEqual(grade(p, i)["score"], 100)
            self.assertEqual(grade(dict(p, code="pass"), i)["score"], 0)
            with self.assertRaises(ValueError):
                grade(dict(p, pins={}), i)

    def test_limits(self):
        for source in [
            "while True: pass",
            "import math",
            "x=2**90",
            'x=open("test")',
            'x="text"',
            "x=1234567",
        ]:
            with self.assertRaises(ValueError):
                tick(source, {})

    def test_boundaries(self):
        for distance in (8, 10, 25):
            for mute in (False, True):
                result = tick(catalog()[2]["code"], dict(distance=distance, mute=mute))
                self.assertEqual(result["led"], distance < 10)
                self.assertEqual(result["buzzer"], distance < 10 and not mute)

    def test_components(self):
        parts = {
            k: k
            for k in [
                "button",
                "toggle",
                "and_gate",
                "or_gate",
                "xor_gate",
                "not_gate",
                "bread",
                "power",
                "servo",
                "digits",
                "tone",
            ]
        }
        result = simulate(
            "servo=190;digits=12;tone=440", {"button": 1, "toggle": 0}, parts
        )
        self.assertEqual(
            [result[k] for k in parts],
            [True, False, False, True, True, False, 1, 1, 180, 9, 440],
        )

    def test_state(self):
        self.assertEqual(
            tick("if a > 5:\n    led=1\nelse:\n    led=0", {"a": 3})["led"], 0
        )
        for prev in [0, 1]:
            self.assertEqual(
                tick(catalog()[7]["code"], dict(prev=prev, soil=41))["pump"], prev
            )


if __name__ == "__main__":
    unittest.main()
