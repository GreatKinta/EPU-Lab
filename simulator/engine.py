"""Bounded interpreter for one sensor sample. Never execute student bytecode."""

import ast
import math
import operator as op

OPS = {
    ast.Add: op.add,
    ast.Sub: op.sub,
    ast.Mult: op.mul,
    ast.Div: op.truediv,
    ast.Mod: op.mod,
    ast.Lt: op.lt,
    ast.LtE: op.le,
    ast.Gt: op.gt,
    ast.GtE: op.ge,
    ast.Eq: op.eq,
    ast.NotEq: op.ne,
    ast.USub: op.neg,
    ast.Not: op.not_,
}


def tick(source, inputs):
    if not isinstance(source, str) or len(source) > 4096:
        raise ValueError("Tối đa 4096 ký tự")
    tree = ast.parse(source)
    if sum(1 for _ in ast.walk(tree)) > 256:
        raise ValueError("Tối đa 256 phần tử cú pháp")
    env = {}

    def number(v):
        if (
            type(v) not in (int, float, bool)
            or not math.isfinite(v)
            or abs(v) > 1000000
        ):
            raise ValueError("Chỉ dùng số trong khoảng ±1000000")
        return v

    for k, v in inputs.items():
        env[k] = number(v)

    def expr(n):
        if isinstance(n, ast.Name) and n.id in env:
            return env[n.id]
        if isinstance(n, ast.Constant):
            return number(n.value)
        if isinstance(n, ast.BoolOp):
            return (all if isinstance(n.op, ast.And) else any)(
                expr(v) for v in n.values
            )
        if isinstance(n, ast.Compare) and len(n.ops) == 1 and type(n.ops[0]) in OPS:
            return OPS[type(n.ops[0])](expr(n.left), expr(n.comparators[0]))
        if isinstance(n, ast.BinOp) and type(n.op) in OPS:
            return number(OPS[type(n.op)](expr(n.left), expr(n.right)))
        if isinstance(n, ast.UnaryOp) and type(n.op) in OPS:
            return number(OPS[type(n.op)](expr(n.operand)))
        if isinstance(n, ast.IfExp):
            return expr(n.body if expr(n.test) else n.orelse)
        raise ValueError(f"Dòng {n.lineno}: biểu thức chưa hỗ trợ hoặc thiếu tín hiệu")

    def statements(nodes):
        for n in nodes:
            if isinstance(n, ast.If):
                statements(n.body if expr(n.test) else n.orelse)
            elif (
                isinstance(n, ast.Assign)
                and len(n.targets) == 1
                and isinstance(n.targets[0], ast.Name)
            ):
                env[n.targets[0].id] = expr(n.value)
            elif not isinstance(n, ast.Pass):
                raise ValueError(
                    f"Dòng {n.lineno}: chỉ hỗ trợ gán, if/else và biểu thức số"
                )

    statements(tree.body)
    return env


def simulate(source, inputs, parts):
    env = tick(source, inputs)
    signals = [v for k, v in inputs.items() if k in parts and k != "clock"]
    a, b = (signals + [0, 0])[:2]
    gates = {
        "and_gate": bool(a and b),
        "or_gate": bool(a or b),
        "not_gate": not a,
        "xor_gate": bool(a) ^ bool(b),
    }
    for key, kind in parts.items():
        if kind in gates:
            env[key] = gates[kind]
        elif kind == "bread":
            env[key] = a
        elif kind == "power":
            env[key] = 1
        elif kind in (
            "fan",
            "relay",
            "pump",
            "buzzer",
            "toggle",
            "pir",
            "reed",
            "button",
            "touch",
        ):
            env[key] = bool(env.get(key, 0))
        elif kind in (
            "servo",
            "motor",
            "led",
            "rgb",
            "tone",
            "strip",
            "bar",
            "digits",
            "stepper",
        ):
            limit = {
                "servo": 180,
                "tone": 20000,
                "bar": 10,
                "digits": 9,
                "stepper": 360,
            }.get(kind, 255)
            env[key] = min(limit, max(0, env.get(key, 0)))
    return env


# Signal-level reference circuits. Each output has a reference expression.
LESSONS = [
    ("LED và nút nhấn", "button", "led=button"),
    (
        "Đèn giao thông",
        "clock",
        "red=clock%9<4;green=clock%9>=4 and clock%9<7;yellow=clock%9>=7",
    ),
    ("Cảnh báo vật cản", "distance", "led=distance<10;buzzer=distance<10 and not mute"),
    ("Đèn tự động", "light", "led=light<30"),
    ("Điều chỉnh độ sáng", "dial", "led=dial*2.55"),
    ("Bộ đếm", "button reset", "digits=0 if reset else (prev+button)%10"),
    ("Nhiệt độ và độ ẩm", "temp humidity", "lcd=temp;fan=temp>30;oled=humidity"),
    ("Vườn tự động", "soil", "relay=soil<30 or (prev and soil<55);pump=relay"),
    ("Cửa tự động", "pir", "servo=90 if pir else 0"),
    ("Cảnh báo khí giả lập", "gas", "rgb=gas>60;buzzer=gas>60 and not mute"),
    ("Bồn nước", "water", "pump=water<80;oled=water"),
    ("Khóa mô hình", "keypad", "servo=90 if keypad==42 else 0;lcd=keypad"),
    ("Trạm thời tiết", "pressure", "oled=pressure"),
    (
        "Bãi đỗ xe",
        "distance rear",
        "servo=90 if distance>10 or rear>10 else 0;lcd=(distance>10)+(rear>10)",
    ),
    ("Giám sát chuyển động", "pir reed", "buzzer=armed and (pir or reed) and not mute"),
    (
        "Phòng học thông minh",
        "pir light temp",
        "led=pir and light<30;fan=pir and temp>30",
    ),
    ("Nhà thông minh", "button", "led=armed;fan=button;servo=90 if armed else 0"),
    (
        "Nông trại thông minh",
        "soil light temp",
        "pump=armed and soil<35;fan=temp>30;led=light<20",
    ),
]


def catalog():
    return [
        dict(
            title=t,
            inputs=i.split(),
            outputs=[x.split("=")[0] for x in s.split(";")],
            code=s.replace(";", "\n"),
        )
        for t, i, s in LESSONS
    ]


def grade(project, lesson):
    spec = catalog()[lesson]
    expected = set(spec["inputs"] + spec["outputs"])
    pins = project["pins"]
    nodes = project["nodes"]
    ids = [n["id"] for n in nodes]
    if (
        len(ids) != len(set(ids))
        or not expected.issubset(ids)
        or "board" not in ids
        or not expected.issubset(pins)
        or len(set(pins.values())) != len(pins)
        or not all(type(p) == int and 0 <= p < 32 for p in pins.values())
    ):
        raise ValueError("Kiểm tra linh kiện và chân nối")
    tests = []
    failures = []
    kinds = {n["id"]: n.get("data", {}).get("kind", n["id"]) for n in nodes}
    if any(kinds[key] != key for key in expected) or kinds["board"] not in (
        "board",
        "uno",
        "pico",
    ):
        raise ValueError("Linh kiện không đúng yêu cầu bài")
    if "inputs" in project and not set(spec["inputs"]).issubset(project["inputs"]):
        raise ValueError("Thiếu cảm biến đầu vào")
    samples = [0, 1, 8, 10, 25, 29, 30, 31, 42, 55, 65, 90]
    for i, v in enumerate(samples):
        for flag in [0, 1]:
            data = {
                k: (flag if k in ("button", "reset", "reed", "pir") else v)
                for k in spec["inputs"]
            }
            for offset, key in enumerate(spec["inputs"][1:], 1):
                data[key] = (
                    (flag + i) % 2
                    if key in ("reset", "reed")
                    else samples[(i + offset * 4) % 12]
                )
            data.update(
                mute=flag, armed=(i + flag) % 2, prev=flag, clock=data.get("clock", i)
            )
            actual = tick(project["code"], data)
            ref = tick(spec["code"], data)
            tests.append(all(actual.get(k) == ref[k] for k in spec["outputs"]))
            if not tests[-1] and len(failures) < 3:
                failures.append(
                    {
                        "inputs": data,
                        "expected": {k: ref[k] for k in spec["outputs"]},
                        "actual": {k: actual.get(k) for k in spec["outputs"]},
                    }
                )
    return dict(
        score=round(100 * sum(tests) / len(tests)),
        passed=sum(tests),
        total=len(tests),
        failures=failures,
    )
