"""Deterministic IoT signal simulation, digital filter algorithms, and firmware generator."""

from __future__ import annotations

import math
import random
import statistics

from app.modules.iot_lab.templates import COMPONENTS_BY_CODE, TEMPLATES_BY_KEY


def _generate_true_signal(template: dict, samples: int) -> list[float]:
    profile = template["signal_profile"]
    base = float(template["base_value"])
    amp = float(template["amplitude"])
    min_v = float(template["min_value"])
    max_v = float(template["max_value"])
    values: list[float] = []
    for i in range(samples):
        t = i / max(1, samples - 1)
        if profile == "thermal_drift":
            # Gradual heat wave + cooling recovery
            val = base + amp * math.sin(2 * math.pi * t - 0.5) + 0.25 * amp * math.sin(4 * math.pi * t)
        elif profile == "obstacle_approach":
            # Robot smoothly approaches an obstacle, slows/turns away, then cruises
            val = base + 0.85 * amp * math.cos(1.3 * math.pi * t) - 0.35 * amp * math.exp(-((t - 0.52) ** 2) / 0.025)
        elif profile == "daylight_cycle":
            # Passing clouds dipping below threshold then clearing
            val = base + amp * math.cos(2 * math.pi * t) - 0.35 * amp * math.exp(-((t - 0.45) ** 2) / 0.02)
        else:
            # Calibration step + smooth low-frequency sine blend
            step = 0.35 * amp if 0.30 <= t <= 0.70 else -0.25 * amp
            val = base + step + 0.45 * amp * math.sin(2 * math.pi * t)
        values.append(round(max(min_v, min(max_v, val)), 3))
    return values


def _inject_noise(
    true_signal: list[float],
    noise_std: float,
    spike_prob: float,
    min_v: float,
    max_v: float,
    seed: int,
) -> list[float]:
    rng = random.Random(seed)
    span = max(1e-6, max_v - min_v)
    noisy: list[float] = []
    for val in true_signal:
        v = val + (rng.gauss(0.0, noise_std) if noise_std > 0 else 0.0)
        if spike_prob > 0 and rng.random() < spike_prob:
            direction = 1.0 if rng.random() >= 0.5 else -1.0
            v += direction * max(noise_std * 3.2, span * 0.22)
        noisy.append(round(max(min_v, min(max_v, v)), 3))
    return noisy


def apply_filter(
    raw: list[float],
    algorithm: str,
    window_size: int,
    kalman_q: float,
    kalman_r: float,
) -> list[float]:
    if not raw or algorithm == "NONE":
        return list(raw)
    if algorithm == "MOVING_AVERAGE":
        out: list[float] = []
        for i in range(len(raw)):
            start = max(0, i - window_size + 1)
            win = raw[start : i + 1]
            out.append(round(sum(win) / len(win), 3))
        return out
    if algorithm == "MEDIAN":
        out = []
        for i in range(len(raw)):
            start = max(0, i - window_size + 1)
            win = raw[start : i + 1]
            out.append(round(float(statistics.median(win)), 3))
        return out
    if algorithm == "KALMAN_1D":
        out = []
        x_est = raw[0]
        p_est = 1.0
        q = max(1e-5, kalman_q)
        r = max(1e-5, kalman_r)
        for z in raw:
            p_pred = p_est + q
            k_gain = p_pred / (p_pred + r)
            x_est = x_est + k_gain * (z - x_est)
            p_est = (1.0 - k_gain) * p_pred
            out.append(round(x_est, 3))
        return out
    return list(raw)


def _evaluate_actuator(
    signal: list[float],
    threshold: float,
    hysteresis: float,
    trigger_mode: str,
    min_v: float,
    max_v: float,
) -> tuple[list[bool], list[int], list[int]]:
    active_list: list[bool] = []
    pwm_list: list[int] = []
    angle_list: list[int] = []
    state = False
    span = max(1e-6, max_v - min_v)
    for val in signal:
        if trigger_mode == "above":
            if not state and val >= threshold:
                state = True
            elif state and val <= threshold - hysteresis:
                state = False
            intensity = max(0.0, (val - (threshold - hysteresis)) / max(1e-6, max_v - (threshold - hysteresis)))
        else:
            if not state and val <= threshold:
                state = True
            elif state and val >= threshold + hysteresis:
                state = False
            intensity = max(0.0, ((threshold + hysteresis) - val) / max(1e-6, (threshold + hysteresis) - min_v))

        pwm = int(round(min(100.0, max(15.0, intensity * 100.0)))) if state else 0
        angle = int(round(((val - min_v) / span) * 180.0))
        active_list.append(state)
        pwm_list.append(pwm)
        angle_list.append(max(0, min(180, angle)))
    return active_list, pwm_list, angle_list


def _rmse(a: list[float], b: list[float]) -> float:
    if not a:
        return 0.0
    mse = sum((x - y) ** 2 for x, y in zip(a, b, strict=True)) / len(a)
    return math.sqrt(mse)


def _mae(a: list[float], b: list[float]) -> float:
    if not a:
        return 0.0
    return sum(abs(x - y) for x, y in zip(a, b, strict=True)) / len(a)


def _snr_db(true_signal: list[float], candidate: list[float]) -> float:
    if not true_signal:
        return 0.0
    mean_true = sum(true_signal) / len(true_signal)
    sig_power = sum((x - mean_true) ** 2 for x in true_signal) / len(true_signal)
    noise_power = sum((x - y) ** 2 for x, y in zip(true_signal, candidate, strict=True)) / len(
        true_signal
    )
    if noise_power <= 1e-9:
        return 60.0
    if sig_power <= 1e-9:
        return 0.0
    return 10.0 * math.log10(sig_power / noise_power)


def _count_rising_edges(states: list[bool]) -> int:
    count = 0
    prev = False
    for cur in states:
        if cur and not prev:
            count += 1
        prev = cur
    return count


def _count_false_triggers(true_states: list[bool], actual_states: list[bool]) -> int:
    return sum(1 for t_s, a_s in zip(true_states, actual_states, strict=True) if t_s != a_s)


def build_wiring(
    controller_code: str,
    sensor_codes: list[str],
    actuator_codes: list[str],
    instrument_codes: list[str],
) -> list[dict]:
    ctrl = COMPONENTS_BY_CODE.get(controller_code) or {
        "code": controller_code,
        "label": controller_code,
        "short_name": controller_code,
        "voltage": "3.3V",
    }
    wires: list[dict] = []
    for code in sensor_codes:
        comp = COMPONENTS_BY_CODE.get(code)
        if not comp:
            continue
        wires.append(
            {
                "from_code": comp["code"],
                "from_label": comp["label"],
                "to_code": ctrl["code"],
                "to_label": ctrl["short_name"],
                "pin": comp.get("default_pin", "GPIO"),
                "bus": comp.get("bus", "Signal"),
                "direction": "input",
            }
        )
    for code in actuator_codes:
        comp = COMPONENTS_BY_CODE.get(code)
        if not comp:
            continue
        wires.append(
            {
                "from_code": ctrl["code"],
                "from_label": ctrl["short_name"],
                "to_code": comp["code"],
                "to_label": comp["label"],
                "pin": comp.get("default_pin", "PWM"),
                "bus": comp.get("bus", "Control"),
                "direction": "output",
            }
        )
    for code in instrument_codes:
        comp = COMPONENTS_BY_CODE.get(code)
        if not comp:
            continue
        wires.append(
            {
                "from_code": ctrl["code"],
                "from_label": ctrl["short_name"],
                "to_code": comp["code"],
                "to_label": comp["label"],
                "pin": comp.get("default_pin", "PROBE"),
                "bus": comp.get("bus", "Measure"),
                "direction": "instrument",
            }
        )
    return wires


def generate_firmware(
    template: dict,
    controller_code: str,
    algorithm: str,
    window_size: int,
    kalman_q: float,
    kalman_r: float,
    threshold: float,
    hysteresis: float,
    language: str,
) -> str:
    ctrl = COMPONENTS_BY_CODE.get(controller_code, {"label": controller_code, "short_name": controller_code})
    unit = template["unit"]
    trigger_mode = template["trigger_mode"]
    cmp_on = ">=" if trigger_mode == "above" else "<="
    cmp_off = "<=" if trigger_mode == "above" else ">="
    off_bound = "THRESHOLD - HYSTERESIS" if trigger_mode == "above" else "THRESHOLD + HYSTERESIS"

    if language == "micropython":
        if algorithm == "KALMAN_1D":
            filter_fn = (
                f"x_est, p_est = None, 1.0\n"
                f"KALMAN_Q, KALMAN_R = {kalman_q}, {kalman_r}\n\n"
                f"def filter_sample(raw_val):\n"
                f"    global x_est, p_est\n"
                f"    if x_est is None:\n"
                f"        x_est = raw_val\n"
                f"    p_pred = p_est + KALMAN_Q\n"
                f"    k_gain = p_pred / (p_pred + KALMAN_R)\n"
                f"    x_est = x_est + k_gain * (raw_val - x_est)\n"
                f"    p_est = (1.0 - k_gain) * p_pred\n"
                f"    return x_est\n"
            )
        elif algorithm == "MEDIAN":
            filter_fn = (
                f"WINDOW = {window_size}\n"
                f"buf = []\n\n"
                f"def filter_sample(raw_val):\n"
                f"    buf.append(raw_val)\n"
                f"    if len(buf) > WINDOW:\n"
                f"        buf.pop(0)\n"
                f"    ordered = sorted(buf)\n"
                f"    return ordered[len(ordered) // 2]\n"
            )
        elif algorithm == "MOVING_AVERAGE":
            filter_fn = (
                f"WINDOW = {window_size}\n"
                f"buf = []\n\n"
                f"def filter_sample(raw_val):\n"
                f"    buf.append(raw_val)\n"
                f"    if len(buf) > WINDOW:\n"
                f"        buf.pop(0)\n"
                f"    return sum(buf) / len(buf)\n"
            )
        else:
            filter_fn = "def filter_sample(raw_val):\n    return raw_val\n"

        return (
            f"# EPU IoT Lab — Mã nguồn MicroPython tự sinh\n"
            f"# Bài thí nghiệm: {template['title']}\n"
            f"# Bộ xử lý: {ctrl['label']} ({controller_code}) | Thuật toán: {algorithm}\n"
            f"import time\n"
            f"from machine import ADC, Pin, PWM\n\n"
            f"SENSOR_PIN = ADC(Pin(34))\n"
            f"ACTUATOR_PWM = PWM(Pin(18), freq=1000)\n"
            f"ALERT_LED = Pin(2, Pin.OUT)\n\n"
            f"THRESHOLD = {threshold}  # {unit}\n"
            f"HYSTERESIS = {hysteresis}  # {unit}\n"
            f"actuator_on = False\n\n"
            f"{filter_fn}\n"
            f"def read_sensor():\n"
            f"    # Chuyển đổi ADC sang thang đo {template['min_value']}..{template['max_value']} {unit}\n"
            f"    ratio = SENSOR_PIN.read_u16() / 65535.0\n"
            f"    return {template['min_value']} + ratio * {round(template['max_value'] - template['min_value'], 3)}\n\n"
            f"while True:\n"
            f"    raw = read_sensor()\n"
            f"    filtered = filter_sample(raw)\n"
            f"    if (not actuator_on) and filtered {cmp_on} THRESHOLD:\n"
            f"        actuator_on = True\n"
            f"    elif actuator_on and filtered {cmp_off} ({off_bound}):\n"
            f"        actuator_on = False\n"
            f"    ALERT_LED.value(1 if actuator_on else 0)\n"
            f"    ACTUATOR_PWM.duty_u16(48000 if actuator_on else 0)\n"
            f"    print(f'RAW={{raw:.2f}} | FILTERED={{filtered:.2f}} {unit} | ACT={{actuator_on}}')\n"
            f"    time.sleep_ms(250)\n"
        )

    # Arduino C++ (.ino)
    if algorithm == "KALMAN_1D":
        filter_cpp = (
            f"float xEst = 0.0f, pEst = 1.0f;\n"
            f"bool kalmanInit = false;\n"
            f"const float KALMAN_Q = {kalman_q}f;\n"
            f"const float KALMAN_R = {kalman_r}f;\n\n"
            f"float filterSample(float rawVal) {{\n"
            f"  if (!kalmanInit) {{ xEst = rawVal; kalmanInit = true; }}\n"
            f"  float pPred = pEst + KALMAN_Q;\n"
            f"  float kGain = pPred / (pPred + KALMAN_R);\n"
            f"  xEst = xEst + kGain * (rawVal - xEst);\n"
            f"  pEst = (1.0f - kGain) * pPred;\n"
            f"  return xEst;\n"
            f"}}\n"
        )
    elif algorithm == "MEDIAN":
        filter_cpp = (
            f"const int WINDOW_SIZE = {window_size};\n"
            f"float winBuf[WINDOW_SIZE];\n"
            f"int winCount = 0, winIdx = 0;\n\n"
            f"float filterSample(float rawVal) {{\n"
            f"  winBuf[winIdx] = rawVal;\n"
            f"  winIdx = (winIdx + 1) % WINDOW_SIZE;\n"
            f"  if (winCount < WINDOW_SIZE) winCount++;\n"
            f"  float tmp[WINDOW_SIZE];\n"
            f"  for (int i = 0; i < winCount; i++) tmp[i] = winBuf[i];\n"
            f"  for (int i = 0; i < winCount - 1; i++)\n"
            f"    for (int j = i + 1; j < winCount; j++)\n"
            f"      if (tmp[j] < tmp[i]) {{ float t = tmp[i]; tmp[i] = tmp[j]; tmp[j] = t; }}\n"
            f"  return tmp[winCount / 2];\n"
            f"}}\n"
        )
    elif algorithm == "MOVING_AVERAGE":
        filter_cpp = (
            f"const int WINDOW_SIZE = {window_size};\n"
            f"float winBuf[WINDOW_SIZE];\n"
            f"int winCount = 0, winIdx = 0;\n\n"
            f"float filterSample(float rawVal) {{\n"
            f"  winBuf[winIdx] = rawVal;\n"
            f"  winIdx = (winIdx + 1) % WINDOW_SIZE;\n"
            f"  if (winCount < WINDOW_SIZE) winCount++;\n"
            f"  float sum = 0.0f;\n"
            f"  for (int i = 0; i < winCount; i++) sum += winBuf[i];\n"
            f"  return sum / winCount;\n"
            f"}}\n"
        )
    else:
        filter_cpp = "float filterSample(float rawVal) { return rawVal; }\n"

    return (
        f"// EPU IoT Lab — Mã nguồn Arduino C++ tự sinh\n"
        f"// Bài thí nghiệm: {template['title']}\n"
        f"// Bộ xử lý: {ctrl['label']} ({controller_code}) | Thuật toán: {algorithm}\n"
        f"#include <Arduino.h>\n\n"
        f"const int SENSOR_PIN = A0;\n"
        f"const int ACTUATOR_PIN = 9;\n"
        f"const int ALERT_LED_PIN = LED_BUILTIN;\n"
        f"const float THRESHOLD = {threshold}f;   // {unit}\n"
        f"const float HYSTERESIS = {hysteresis}f; // {unit}\n"
        f"bool actuatorOn = false;\n\n"
        f"{filter_cpp}\n"
        f"float readSensor() {{\n"
        f"  float ratio = analogRead(SENSOR_PIN) / 1023.0f;\n"
        f"  return {template['min_value']}f + ratio * {round(template['max_value'] - template['min_value'], 3)}f;\n"
        f"}}\n\n"
        f"void setup() {{\n"
        f"  Serial.begin(115200);\n"
        f"  pinMode(ACTUATOR_PIN, OUTPUT);\n"
        f"  pinMode(ALERT_LED_PIN, OUTPUT);\n"
        f"}}\n\n"
        f"void loop() {{\n"
        f"  float raw = readSensor();\n"
        f"  float filtered = filterSample(raw);\n"
        f"  if (!actuatorOn && filtered {cmp_on} THRESHOLD) actuatorOn = true;\n"
        f"  else if (actuatorOn && filtered {cmp_off} ({off_bound})) actuatorOn = false;\n"
        f"  digitalWrite(ALERT_LED_PIN, actuatorOn ? HIGH : LOW);\n"
        f"  analogWrite(ACTUATOR_PIN, actuatorOn ? 190 : 0);\n"
        f"  Serial.print(\"RAW=\"); Serial.print(raw, 2);\n"
        f"  Serial.print(\" | FILTERED=\"); Serial.print(filtered, 2);\n"
        f"  Serial.print(\" {unit} | ACT=\"); Serial.println(actuatorOn ? \"ON\" : \"OFF\");\n"
        f"  delay(250);\n"
        f"}}\n"
    )


def run_simulation(params: dict) -> dict:
    template = TEMPLATES_BY_KEY[params["template_key"]]
    controller_code = params.get("controller_code") or template["controller_code"]
    sensor_codes = params.get("sensor_codes") or list(template["sensor_codes"])
    actuator_codes = params.get("actuator_codes") or list(template["actuator_codes"])
    instrument_codes = params.get("instrument_codes") if params.get("instrument_codes") is not None else list(template["instrument_codes"])
    samples = int(params["samples"])
    algorithm = params["algorithm"]
    compare_algorithm = params.get("compare_algorithm")
    window_size = int(params["window_size"])
    kalman_q = float(params["kalman_q"])
    kalman_r = float(params["kalman_r"])
    threshold = float(params["threshold"])
    hysteresis = float(params["hysteresis"])
    noise_std = float(params["noise_std"])
    spike_prob = float(params["spike_prob"])
    seed = int(params["seed"])
    language = params["language"]

    min_v = float(template["min_value"])
    max_v = float(template["max_value"])
    trigger_mode = template["trigger_mode"]

    true_sig = _generate_true_signal(template, samples)
    raw_sig = _inject_noise(true_sig, noise_std, spike_prob, min_v, max_v, seed)
    filtered_sig = apply_filter(raw_sig, algorithm, window_size, kalman_q, kalman_r)
    compare_sig = (
        apply_filter(raw_sig, compare_algorithm, window_size, kalman_q, kalman_r)
        if compare_algorithm
        else None
    )

    true_act, _, _ = _evaluate_actuator(true_sig, threshold, hysteresis, trigger_mode, min_v, max_v)
    raw_act, _, _ = _evaluate_actuator(raw_sig, threshold, hysteresis, trigger_mode, min_v, max_v)
    filt_act, pwm_vals, angle_vals = _evaluate_actuator(
        filtered_sig, threshold, hysteresis, trigger_mode, min_v, max_v
    )

    raw_rmse = round(_rmse(true_sig, raw_sig), 4)
    filtered_rmse = round(_rmse(true_sig, filtered_sig), 4)
    filtered_mae = round(_mae(true_sig, filtered_sig), 4)
    max_error = round(
        max((abs(a - b) for a, b in zip(true_sig, filtered_sig, strict=True)), default=0.0), 4
    )
    noise_reduction_pct = (
        round(((raw_rmse - filtered_rmse) / raw_rmse) * 100.0, 2) if raw_rmse > 1e-9 else 0.0
    )
    snr_raw_db = round(_snr_db(true_sig, raw_sig), 2)
    snr_filtered_db = round(_snr_db(true_sig, filtered_sig), 2)
    snr_gain_db = round(snr_filtered_db - snr_raw_db, 2)
    trigger_count = _count_rising_edges(filt_act)
    actuator_duty_pct = round((sum(1 for x in filt_act if x) / max(1, len(filt_act))) * 100.0, 1)
    false_triggers_raw = _count_false_triggers(true_act, raw_act)
    false_triggers_filtered = _count_false_triggers(true_act, filt_act)

    compare_rmse = round(_rmse(true_sig, compare_sig), 4) if compare_sig is not None else None
    compare_snr_gain_db = (
        round(_snr_db(true_sig, compare_sig) - snr_raw_db, 2) if compare_sig is not None else None
    )

    unit = template["unit"]
    series = []
    for i in range(samples):
        status_txt = "CANH BAO ON" if filt_act[i] else "ON DINH OK"
        line1 = f"VAL:{filtered_sig[i]:>5.1f} {unit}"[:16]
        line2 = f"{status_txt:<11} {pwm_vals[i]:>3d}%"[:16]
        point = {
            "t": i,
            "true_value": true_sig[i],
            "raw_value": raw_sig[i],
            "filtered_value": filtered_sig[i],
            "actuator_on": filt_act[i],
            "pwm_percent": pwm_vals[i],
            "motor_angle": angle_vals[i],
            "lcd_line1": line1,
            "lcd_line2": line2,
        }
        if compare_sig is not None:
            point["compare_value"] = compare_sig[i]
        series.append(point)

    equipment_codes: list[str] = []
    for code in [controller_code, *sensor_codes, *actuator_codes, *instrument_codes]:
        if code and code not in equipment_codes:
            equipment_codes.append(code)

    generated_code = generate_firmware(
        template=template,
        controller_code=controller_code,
        algorithm=algorithm,
        window_size=window_size,
        kalman_q=kalman_q,
        kalman_r=kalman_r,
        threshold=threshold,
        hysteresis=hysteresis,
        language=language,
    )

    return {
        "template_key": template["key"],
        "template_title": template["title"],
        "signal_label": template["signal_label"],
        "unit": unit,
        "min_value": min_v,
        "max_value": max_v,
        "trigger_mode": trigger_mode,
        "threshold": threshold,
        "hysteresis": hysteresis,
        "algorithm": algorithm,
        "compare_algorithm": compare_algorithm,
        "controller_code": controller_code,
        "equipment_codes": equipment_codes,
        "wiring": build_wiring(controller_code, sensor_codes, actuator_codes, instrument_codes),
        "metrics": {
            "raw_rmse": raw_rmse,
            "filtered_rmse": filtered_rmse,
            "filtered_mae": filtered_mae,
            "max_error": max_error,
            "noise_reduction_pct": noise_reduction_pct,
            "snr_raw_db": snr_raw_db,
            "snr_filtered_db": snr_filtered_db,
            "snr_gain_db": snr_gain_db,
            "trigger_count": trigger_count,
            "actuator_duty_pct": actuator_duty_pct,
            "false_triggers_raw": false_triggers_raw,
            "false_triggers_filtered": false_triggers_filtered,
            "compare_rmse": compare_rmse,
            "compare_snr_gain_db": compare_snr_gain_db,
        },
        "series": series,
        "generated_language": language,
        "generated_code": generated_code,
    }
